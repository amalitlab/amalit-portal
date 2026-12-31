/**
 * portal#3756 (amalit-server#9655) — the App's one list of default deciders, and renaming a log, on the Questions tab.
 * The control is for managers; the server's refusal is the gate. A person who does not manage the App reads the list only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const decider = (id: string, name: string) => ({ ...person(id, name), urn: `hrn:user:acme.com:${name.toLowerCase()}` });
const log = (over: Record<string, unknown> = {}) => ({
  id: 'l1', urn: 'hrn:node:acme.com:team:questions', name: 'Questions for Holger', memoryId: 'm1', prefix: 'D', portalUrl: null,
  defaultDeciders: [person('u1', 'Ada')], eligibleDeciders: [person('u1', 'Ada')], revSeq: 7, ...over,
});
const base = (over: Record<string, unknown> = {}) => ({
  app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null },
  filter: { status: 'pending', assignee: { kind: 'me' }, sort: 'priority', priority: [], search: '', offset: 0 }, viewerId: 'u1', impersonating: null,
  questions: { kind: 'ok', value: { total: 0, items: [] } }, logs: { kind: 'ok', value: [log()] },
  appDeciders: { kind: 'ok', deciders: [decider('u1', 'Ada'), decider('u2', 'Bob')], viewerManages: true },
  people: { people: [person('u1', 'Ada'), person('u2', 'Bob'), person('u3', 'Cleo')], withheld: false, failed: false },
  navigation: { offset: 0, count: 0, total: 0, previousHref: null, nextHref: null }, setup: null,
  ...over,
});
async function mount(data: Record<string, unknown>, form: unknown = null) {
  const m = mountComponent(Page as never, { data, form } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
}
const text = (m: Mounted<any>) => m.target.textContent!.replace(/\s+/g, ' ');
const section = (m: Mounted<any>) => m.target.querySelector<HTMLElement>('[data-testid=app-deciders]');
const button = (root: ParentNode, label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null;
const press = async (b: HTMLElement) => { b.click(); flushSync(); await tick(3); };

describe('the App’s default deciders', () => {
  it('shows each person once, with their URN', async () => {
    const m = await mount(base());
    const s = section(m)!;
    expect(s.textContent).toContain('Ada');
    expect(s.textContent).toContain('Bob');
    expect(s.textContent!.replace(/\s+/g, '')).toContain('hrn:user:acme.com:ada');
    expect(s.querySelectorAll('h2').length).toBe(1);
  });
  it('a manager gets a Change button that opens a form of people, a reason, and the 1 to 20 bound', async () => {
    const m = await mount(base());
    await press(button(section(m)!, 'Change')!);
    const f = section(m)!.querySelector<HTMLFormElement>('form[action="?/setAppDeciders"]')!;
    expect([...f.querySelectorAll<HTMLInputElement>('input[type=checkbox][name=deciders]')].map((b) => [b.value, b.checked])).toEqual([['u1', true], ['u2', true], ['u3', false]]);
    expect(f.querySelector('textarea[name=reason], input[name=reason]')).not.toBeNull();
    expect(f.textContent).toContain('Choose between 1 and 20 people.');
    expect(button(f, 'Save')).not.toBeNull();
  });
  it('a person who does not manage the App reads the list and has no control', async () => {
    const m = await mount(base({ appDeciders: { kind: 'ok', deciders: [decider('u1', 'Ada')], viewerManages: false } }));
    expect(section(m)!.textContent).toContain('Ada');
    expect(button(section(m)!, 'Change')).toBeNull();
    expect(section(m)!.querySelector('form')).toBeNull();
  });
  it('no list yet is said so, and is not shown as an empty list', async () => {
    const m = await mount(base({ appDeciders: { kind: 'ok', deciders: null, viewerManages: true } }));
    expect(section(m)!.textContent).toContain('No default deciders yet.');
    expect(button(section(m)!, 'Set')).not.toBeNull();
  });
  it('a failed read says so', async () => {
    const m = await mount(base({ appDeciders: { kind: 'failed' } }));
    expect(section(m)!.querySelector('[role=alert]')).not.toBeNull();
  });
  it('shows the server’s refusal where the form is', async () => {
    const m = await mount(base(), { appDeciders: { error: 'Only whoever manages this App, signed in as themselves, can change who decides.' } });
    expect(section(m)!.querySelector('[role=alert]')!.textContent).toContain('Only whoever manages this App, signed in as themselves, can change who decides.');
  });
  it('the log lines no longer say to use the command line, which the server now refuses', async () => {
    const m = await mount(base());
    expect(text(m)).not.toContain('amalit question log set-deciders');
  });
});

describe('renaming a log', () => {
  const rename = (m: Mounted<any>) => m.target.querySelector<HTMLFormElement>('form[action="?/renameLog"]');
  it('a manager gets a Rename button that opens a form carrying the log and the revision shown', async () => {
    const m = await mount(base());
    const row = m.target.querySelector<HTMLElement>('[data-testid=question-log]')!;
    await press(button(row, 'Rename')!);
    const f = rename(m)!;
    expect(f.querySelector<HTMLInputElement>('input[name=name]')!.value).toBe('Questions for Holger');
    expect(f.querySelector<HTMLInputElement>('input[name=logRef]')!.value).toBe('l1');
    expect(f.querySelector<HTMLInputElement>('input[name=revision]')!.value).toBe('7');
    expect(button(f, 'Save')).not.toBeNull();
  });
  it('no Rename for a person who does not manage the App', async () => {
    const m = await mount(base({ appDeciders: { kind: 'ok', deciders: [decider('u1', 'Ada')], viewerManages: false } }));
    expect(button(m.target.querySelector<HTMLElement>('[data-testid=question-log]')!, 'Rename')).toBeNull();
  });
  it('a revision conflict is shown on that log: someone changed it, reload', async () => {
    const m = await mount(base(), { renameLog: { logRef: 'l1', error: 'Someone changed it. Reload and try again.' } });
    const row = m.target.querySelector<HTMLElement>('[data-testid=question-log]')!;
    expect(row.querySelector('[role=alert]')!.textContent).toContain('Someone changed it. Reload and try again.');
  });
  it('another log’s refusal is not shown on this one', async () => {
    const m = await mount(base(), { renameLog: { logRef: 'other', error: 'x' } });
    expect(m.target.querySelector('[data-testid=question-log] [role=alert]')).toBeNull();
  });
});

describe('review fixes (BLIND P2, UX P2/P3)', () => {
  const memory = (id: string, name: string) => ({ id, name, urn: `hrn:mem:acme.com:${id}` });
  const noLog = (over: Record<string, unknown> = {}) => base({
    logs: { kind: 'ok', value: [] },
    setup: { memories: [memory('m1', 'Team notes')], deciders: { people: [person('u1', 'Ada'), person('u2', 'Bob')], fixed: false }, viewer: person('u1', 'Ada') },
    ...over,
  });
  it('once the App has its list the setup form asks no one to decide, and says the App’s list applies', async () => {
    const m = await mount(noLog());
    const f = m.target.querySelector<HTMLFormElement>('form[data-testid=question-log-setup]')!;
    expect(f.querySelector('input[name=deciders]')).toBeNull();
    expect(f.textContent).not.toContain('Choose at least one');
    expect(f.textContent).toContain('The App’s default deciders decide.');
  });
  it('with no App list yet the setup form still asks who decides', async () => {
    const m = await mount(noLog({ appDeciders: { kind: 'ok', deciders: null, viewerManages: true } }));
    expect(m.target.querySelector('form[data-testid=question-log-setup] input[name=deciders]')).not.toBeNull();
  });
  it('a failed read of the App’s list is not "no list": the setup form asks no one and says the list, if there is one, applies', async () => {
    const m = await mount(noLog({ appDeciders: { kind: 'failed' } }));
    const f = m.target.querySelector<HTMLFormElement>('form[data-testid=question-log-setup]')!;
    expect(f.querySelector('input[name=deciders]')).toBeNull();
    expect(f.textContent).toContain('The App’s default deciders could not be loaded. If it has a list, it applies.');
  });
  it('a refused save keeps the form open with what was typed and ticked', async () => {
    const m = await mount(base(), { appDeciders: { error: 'Choose between 1 and 20 people.', values: { deciders: ['u3'], reason: 'because' } } });
    const f = section(m)!.querySelector<HTMLFormElement>('form[action^="?/setAppDeciders"]')!;
    expect([...f.querySelectorAll<HTMLInputElement>('input[name=deciders]')].map((b) => [b.value, b.checked])).toEqual([['u1', false], ['u2', false], ['u3', true]]);
    expect(f.querySelector<HTMLInputElement>('[name=reason]')!.value).toBe('because');
  });
  it('a refused rename keeps that log’s form open with the name and reason typed', async () => {
    const m = await mount(base(), { renameLog: { logRef: 'l1', error: 'Someone changed it. Reload and try again.', values: { name: 'Questions', reason: 'plain' } } });
    const f = m.target.querySelector<HTMLFormElement>('form[action^="?/renameLog"]')!;
    expect(f.querySelector<HTMLInputElement>('input[name=name]')!.value).toBe('Questions');
    expect(f.querySelector<HTMLInputElement>('input[name=reason]')!.value).toBe('plain');
  });
  it('a log’s own "Decided by" line shows only while the App has no list, so the deciders are said once', async () => {
    const withList = await mount(base());
    expect(text(withList)).not.toContain('Decided by');
    const without = await mount(base({ appDeciders: { kind: 'ok', deciders: null, viewerManages: true } }));
    expect(text(without)).toContain('Decided by: Ada');
  });
  it('each Rename button names its log for a screen reader', async () => {
    const m = await mount(base());
    expect(button(m.target.querySelector<HTMLElement>('[data-testid=question-log]')!, 'Rename')!.getAttribute('aria-label')).toBe('Rename Questions for Holger');
  });
});
