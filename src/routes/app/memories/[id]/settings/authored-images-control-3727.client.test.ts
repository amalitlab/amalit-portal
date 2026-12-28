/**
 * portal#3727 (QAKO = memory): the control for a memory's authored remote images, on the memory's settings page.
 *
 * Starts from what the person wants to do (show images, show them as text, go back to the default), not from the API: a keep, set or
 * clear mutation is buttons, never a mode dropdown. Shown only to someone who may change it (the server still decides), and never on a
 * value the page could not read. One title, plain verbs, every string through t().
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';
import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; resetStubPage(); });

type Setting = { enabled: boolean; isSet: boolean } | null;
async function mountSettings(opts: { authoredImages: Setting; canManage?: boolean; impersonation?: unknown; form?: unknown }) {
  const graph = settingsGraph({ organizationId: null, userId: OWNER_ID, urn: 'ama:mem:owner:mine' });
  const forms = await settingsForms(graph);
  const props = reactiveProps<Record<string, unknown>>({
    data: {
      graph, user: OWNER, ownerUserId: OWNER_ID, owner: OWNER, org: null, allOrgs: [], canWriteMemory: opts.canManage !== false, canManageMemory: opts.canManage !== false,
      impersonation: opts.impersonation ?? null, roleConfigAvailable: true, transferCanDelete: false, authoredImages: opts.authoredImages, ...forms,
    } as never,
    form: (opts.form ?? null) as never,
  });
  setStubPage('http://localhost/app/memories/mem-1/settings', { id: 'mem-1' });
  page.update((current) => ({ ...current, data: props.data as Record<string, unknown> }));
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  return mounted.target;
}
const section = (t: HTMLElement) => t.querySelector<HTMLElement>('#authored-images');
const buttons = (s: HTMLElement) => [...s.querySelectorAll('button')].map((b) => `${b.textContent?.trim()}=${b.getAttribute('value')}`);

describe('the memory settings control for authored images (#3727)', () => {
  it('off by default: says images show as text, offers "Show images" and nothing to go back to', async () => {
    const s = section(await mountSettings({ authoredImages: { enabled: false, isSet: false } }))!;
    expect(s).not.toBeNull();
    expect(s.textContent).toContain('Images are shown as the text written.');
    expect(buttons(s)).toEqual(['Show images=on']);
  });

  it('on and set by someone: says images show, offers "Show as text" and "Use the default"', async () => {
    const s = section(await mountSettings({ authoredImages: { enabled: true, isSet: true } }))!;
    expect(s.textContent).toContain('Images are shown.');
    expect(buttons(s)).toEqual(['Show as text=off', 'Use the default=default']);
  });

  it('off and set by someone: offers "Show images" and "Use the default"', async () => {
    const s = section(await mountSettings({ authoredImages: { enabled: false, isSet: true } }))!;
    expect(buttons(s)).toEqual(['Show images=on', 'Use the default=default']);
  });

  it('on by the class default: offers "Show as text" only, since there is no choice to clear', async () => {
    const s = section(await mountSettings({ authoredImages: { enabled: true, isSet: false } }))!;
    expect(s.textContent).toContain('Images are shown.');
    expect(buttons(s)).toEqual(['Show as text=off']);
  });

  it('is a form posting to the action, with each button carrying its choice, and no mode dropdown', async () => {
    const s = section(await mountSettings({ authoredImages: { enabled: true, isSet: true } }))!;
    const form = s.querySelector('form')!;
    expect(form.getAttribute('method')?.toLowerCase()).toBe('post');
    expect(form.getAttribute('action')).toBe('?/setAuthoredImages');
    for (const b of s.querySelectorAll('button')) expect(b.getAttribute('name')).toBe('choice');
    expect(s.querySelector('select, input[type="radio"], [role="combobox"], [role="listbox"]')).toBeNull();
  });

  it('has one title, and the help text says why, once', async () => {
    const s = section(await mountSettings({ authoredImages: { enabled: false, isSet: false } }))!;
    const headings = [...s.querySelectorAll('h1,h2,h3,h4,legend')].map((h) => h.textContent?.trim());
    expect(headings).toEqual(['Images']);
    const text = s.textContent ?? '';
    expect(text.match(/request/gi)?.length ?? 0).toBeGreaterThan(0);
    // the title is not repeated as a caption or a label
    expect(text.match(/\bImages\b/g)?.length).toBeLessThanOrEqual(3);
  });

  it('is not shown to someone who cannot change it', async () => {
    expect(section(await mountSettings({ authoredImages: { enabled: false, isSet: false }, canManage: false }))).toBeNull();
  });

  it('is not shown while impersonating: the server refuses an impersonation', async () => {
    expect(section(await mountSettings({ authoredImages: { enabled: false, isSet: false }, impersonation: { userId: 'x' } }))).toBeNull();
  });

  it('is not shown when the value could not be read: it would claim one it does not know', async () => {
    expect(section(await mountSettings({ authoredImages: null }))).toBeNull();
  });

  it('shows the result of a save, and a refusal where a screen reader will hear it', async () => {
    const ok = await mountSettings({ authoredImages: { enabled: true, isSet: true }, form: { authoredImagesSaved: { enabled: true, isSet: true } } });
    expect(section(ok)!.querySelector('[role="status"]')?.textContent).toContain('Saved');
    mounted?.unmount();
    const bad = await mountSettings({ authoredImages: { enabled: true, isSet: true }, form: { authoredImagesError: 'The setting could not be saved.' } });
    expect(section(bad)!.querySelector('[role="alert"]')?.textContent).toContain('could not be saved');
  });
});
