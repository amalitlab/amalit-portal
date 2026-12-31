/**
 * portal#3793 (the follow-ups of #3768's review): focus into the opened deciders form, one condition for the manager link and the
 * section, the ask block's title, a guarded double submit, the feedback after an ask, and a failed deciders read that is not "no list".
 */
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import pageSource from './+page.svelte?raw';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const shared = { id: 'm1', urn: 'ama:mem:acme.com:team', name: 'Team' };
const log = (over: Record<string, unknown> = {}) => ({
  id: 'l1', urn: 'ama:node:acme.com:team:questions', name: 'Questions', memoryId: 'm1', prefix: 'D', portalUrl: null,
  defaultDeciders: [person('u1', 'Ada')], eligibleDeciders: [person('u1', 'Ada')], revSeq: 7, ...over,
});
const FILTER = { status: 'pending', assignee: { kind: 'me' }, sort: 'priority', priority: [], search: '', offset: 0 };
const base = (over: Record<string, unknown> = {}) => ({
  app: { id: 'a1', name: 'Team', urn: 'ama:app:acme.com:team', organizationId: null },
  filter: FILTER, viewerId: 'u1', impersonating: null,
  questions: { kind: 'ok', value: { total: 0, items: [] } }, logs: { kind: 'ok', value: [] },
  appDeciders: { kind: 'ok', deciders: null, viewerManages: true },
  people: { people: [person('u1', 'Ada'), person('u2', 'Bob')], withheld: false, failed: false },
  navigation: { offset: 0, count: 0, total: 0, previousHref: null, nextHref: null },
  setup: null, ask: null, justAsked: false,
  ...over,
});
const noDeciders = { ask: { error: 'No one is chosen.', code: 'QUESTION_NO_DECIDERS', values: { title: 'Ship?', background: '' }, choices: null, memoryId: null } };
async function mount(data: Record<string, unknown>, form: unknown = null) {
  const m = mountComponent(Page as never, { data, form } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
}
const text = (m: Mounted<any>) => m.target.textContent!.replace(/\s+/g, ' ');
const section = (m: Mounted<any>) => m.target.querySelector<HTMLElement>('[data-testid=app-deciders]');
const link = (m: Mounted<any>) => m.target.querySelector<HTMLAnchorElement>('[data-testid=question-ask-deciders]');
const press = async (b: HTMLElement) => { b.click(); flushSync(); await tick(3); };
const markup = pageSource.split('</script>').slice(1).join('</script>');

describe('item 1: focus goes into the deciders form that "Choose who decides" opens', () => {
  it('the link opens the form and, after the tick, the first field has focus', async () => {
    const m = await mount(base(), noDeciders);
    expect(section(m)!.querySelector('form')).toBeNull();
    await press(link(m)!);
    const first = section(m)!.querySelector<HTMLInputElement>('form input[name=deciders]');
    expect(first).not.toBeNull();
    expect(document.activeElement).toBe(first);
  });
  it('the Set button of the section does the same: one routine for both ways in', async () => {
    const m = await mount(base());
    await press([...section(m)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Set')!);
    expect(document.activeElement).toBe(section(m)!.querySelector('form input[name=deciders]'));
  });
  it('with no one to choose from, focus goes to the reason field, never nowhere', async () => {
    const m = await mount(base({ people: { people: [], withheld: false, failed: false } }), noDeciders);
    await press(link(m)!);
    expect(document.activeElement).toBe(section(m)!.querySelector('#app-deciders-reason'));
  });
});

describe('item 2: the manager link and the section it points at are one condition', () => {
  it('whenever the link points at #app-deciders, that section is on the page', async () => {
    const states: [string, Record<string, unknown>][] = [
      ['a manager', {}],
      ['a manager, the list set', { appDeciders: { kind: 'ok', deciders: [person('u1', 'Ada')], viewerManages: true } }],
      ['not a manager', { appDeciders: { kind: 'ok', deciders: null, viewerManages: false } }],
      ['a manager while impersonating', { impersonating: 'Bob' }],
      ['the read failed', { appDeciders: { kind: 'failed' } }],
    ];
    for (const [name, over] of states) {
      const m = await mount(base(over), noDeciders);
      const a = link(m);
      expect(a, name).not.toBeNull();
      if (a!.getAttribute('href') === '#app-deciders') expect(m.target.querySelector('#app-deciders'), name).not.toBeNull();
      else expect(a!.getAttribute('href'), name).toBe('/app/apps/a1');
    }
  });
  it('the section and the link read one derived value, so they cannot drift apart', () => {
    expect(pageSource).toMatch(/const decidersShown = \$derived\(read\?\.kind !== 'not-participant' && appDeciders !== null\)/);
    expect(markup).toMatch(/\{#if decidersShown\}\s*<section id="app-deciders"/);
    expect(markup).toMatch(/\{#if manages && decidersShown\}/);
  });
});

describe('item 3: the ask block says what is true about the log', () => {
  const title = (m: Mounted<any>) => m.target.querySelector('#questions-ask-title')!.textContent!.trim();
  it('with no log yet it is the first question, and says the question starts the log', async () => {
    const m = await mount(base({ ask: { memory: shared } }));
    expect(title(m)).toBe('Ask the first question');
    expect(text(m)).toContain('The first question starts this App’s question log');
  });
  it('after the page learns a log exists it says neither "first" nor that the question starts the log', async () => {
    const m = await mount(base(), noDeciders);
    expect(title(m)).toBe('Ask a question');
    expect(text(m)).not.toContain('starts this App’s question log');
    expect(text(m)).toContain('The question goes in this App’s question log.');
  });
});

describe('item 4: a second click sends nothing', () => {
  it('the first submit goes through and disables the button; the second is stopped', async () => {
    const m = await mount(base({ ask: { memory: shared } }));
    const form = m.target.querySelector<HTMLFormElement>('form[data-testid=question-ask]')!;
    const send = () => { const e = new Event('submit', { bubbles: true, cancelable: true }); form.dispatchEvent(e); flushSync(); return e.defaultPrevented; };
    expect(send()).toBe(false);
    expect(form.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    expect(send()).toBe(true);
  });
});

describe('item 4: after an ask, the page says so, and says when the list may not show it', () => {
  const note = (m: Mounted<any>) => m.target.querySelector('[data-testid=question-just-asked]');
  const mountAsked = (over: Record<string, unknown>) => mount(base({ justAsked: true, logs: { kind: 'ok', value: [log()] }, ...over }));
  it('is absent unless the ask just happened', async () => {
    expect(note(await mount(base({ logs: { kind: 'ok', value: [log()] } })))).toBeNull();
  });
  it('is content of the list’s one status region: the page keeps exactly one, and the note has no role of its own', async () => {
    const m = await mountAsked({});
    expect(m.target.querySelectorAll('[role=status]').length).toBe(1);
    expect(note(m)!.closest('[role=status]')).not.toBeNull();
    expect(note(m)!.getAttribute('role')).toBeNull();
  });
  it('says the question was asked, and with the default filter that the list may not show it, with a link to all of them', async () => {
    const m = await mountAsked({});
    expect(note(m)!.textContent).toContain('Your question was asked.');
    expect(note(m)!.textContent).toContain('This list is filtered, so it may not show it.');
    expect(note(m)!.querySelector('a')!.getAttribute('href')).toBe('/app/apps/a1/questions?status=all&assignee=all');
  });
  it('with nothing filtered it only says it was asked', async () => {
    const m = await mountAsked({ filter: { ...FILTER, status: 'all', assignee: { kind: 'all' } } });
    expect(note(m)!.textContent).toContain('Your question was asked.');
    expect(note(m)!.textContent).not.toContain('filtered');
    expect(note(m)!.querySelector('a')).toBeNull();
  });
});

describe('item 5: a failed deciders read is not "no list"', () => {
  const lines = (m: Mounted<any>) => [...m.target.querySelectorAll('[data-testid=question-log] p')].map((p) => p.textContent!.replace(/\s+/g, ' ').trim());
  it('the App has no list: each log shows its own deciders', async () => {
    const m = await mount(base({ logs: { kind: 'ok', value: [log()] } }));
    expect(lines(m)).toContain('Decided by: Ada');
  });
  it('the read failed: no log shows "Decided by", and each says the read failed', async () => {
    const m = await mount(base({ appDeciders: { kind: 'failed' }, logs: { kind: 'ok', value: [log()] } }));
    expect(text(m)).not.toContain('Decided by');
    expect(lines(m)).toContain('Who decides could not be loaded. Reload to try again.');
  });
  it('the App has a list: the section above says who, and no log repeats or contradicts it', async () => {
    const m = await mount(base({ appDeciders: { kind: 'ok', deciders: [person('u2', 'Bob')], viewerManages: false }, logs: { kind: 'ok', value: [log()] } }));
    expect(text(m)).not.toContain('Decided by');
    expect(text(m)).not.toContain('could not be loaded');
  });
});

describe('item 7: a form that went out with no deciders field says so', () => {
  const setupData = (appDeciders: unknown) => base({
    appDeciders, logs: { kind: 'ok', value: [] },
    setup: { memories: [{ id: 'm1', name: 'Team', urn: shared.urn }], deciders: { people: [person('u1', 'Ada')], fixed: false }, viewer: person('u1', 'Ada') },
  });
  it('the form carries a marker when the list could not be read, and none when it could', async () => {
    const failed = await mount(setupData({ kind: 'failed' }));
    expect(failed.target.querySelector('form[data-testid=question-log-setup] input[name=decidersUnread][value="1"]')).not.toBeNull();
    const ok = await mount(setupData({ kind: 'ok', deciders: null, viewerManages: true }));
    expect(ok.target.querySelector('input[name=decidersUnread]')).toBeNull();
  });
});

describe('item 4: a key means one thing (#3793)', () => {
  it('the rename form has its own Why, Save and Cancel keys; the deciders form keeps its own, each used once', () => {
    for (const key of ['app.questions.deciders.reason', 'app.questions.deciders.save', 'app.questions.deciders.cancel']) {
      expect(pageSource.split(`t('${key}'`).length - 1, key).toBe(1);
    }
    for (const key of ['app.questions.rename.reason', 'app.questions.rename.save', 'app.questions.rename.cancel']) {
      expect(pageSource.split(`t('${key}'`).length - 1, key).toBe(1);
    }
  });
});

describe('#3794 LOCAL F1 and BLIND F2: a page restored from the back-forward cache gets its Ask button back', () => {
  const restore = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  it('a restored page (persisted) enables Ask again; an ordinary pageshow does not', async () => {
    const m = await mount(base({ ask: { memory: shared } }));
    const form = m.target.querySelector<HTMLFormElement>('form[data-testid=question-ask]')!;
    const button = () => form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); flushSync();
    expect(button().disabled).toBe(true);
    restore(false); flushSync();
    expect(button().disabled).toBe(true);
    restore(true); flushSync();
    expect(button().disabled).toBe(false);
  });
});

describe('#3794 LOCAL F2 and BLIND F1: the just-asked note is said once', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); resetNavigationCalls(); });
  it('after the page shows the note it takes asked=1 out of the address, so a reload or a bookmark does not repeat it', async () => {
    window.history.replaceState(null, '', '/app/apps/a1/questions?status=all&asked=1');
    resetNavigationCalls();
    const m = await mount(base({ justAsked: true, logs: { kind: 'ok', value: [log()] } }));
    expect(m.target.querySelector('[data-testid=question-just-asked]')).not.toBeNull();
    // Not in onMount: on a hard load Kit's router is not up yet and replaceState throws (#3794 LOCAL F2). It runs once the load has settled.
    expect(navigationCalls.filter((c) => c.fn === 'replaceState')).toEqual([]);
    await wait(120);
    const calls = navigationCalls.filter((c) => c.fn === 'replaceState');
    expect(calls).toHaveLength(1);
    const url = calls[0].args[0] as URL;
    expect(url.searchParams.has('asked')).toBe(false);
    expect(url.searchParams.get('status')).toBe('all');
  });
  it('a page that did not just ask touches the address not at all', async () => {
    resetNavigationCalls();
    await mount(base({ logs: { kind: 'ok', value: [log()] } }));
    expect(navigationCalls.filter((c) => c.fn === 'replaceState')).toEqual([]);
  });
});
