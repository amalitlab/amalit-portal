/**
 * portal#3761 — the App's empty Questions page on screen: the ask comes first, the refusals read in words, and the ambiguous list
 * re-asks in the log the person picks.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const shared = { id: 'm1', urn: 'ama:mem:acme.com:team', name: 'Team' };
const noLog = (over: Record<string, unknown> = {}) => ({
  app: { id: 'a1', name: 'Team', urn: 'ama:app:acme.com:team', organizationId: null },
  filter: { status: 'pending', assignee: { kind: 'me' }, sort: 'priority', priority: [], search: '', offset: 0 }, viewerId: 'u1', impersonating: null,
  questions: { kind: 'ok', value: { total: 0, items: [] } }, logs: { kind: 'ok', value: [] },
  people: { people: [person('u1', 'Ada')], withheld: false, failed: false },
  navigation: { offset: 0, count: 0, total: 0, previousHref: null, nextHref: null },
  setup: { memories: [{ id: 'm1', name: 'Team', urn: shared.urn }], deciders: { people: [person('u1', 'Ada')], fixed: false }, viewer: person('u1', 'Ada') },
  ask: { memory: shared },
  ...over,
});
async function mount(data: Record<string, unknown>, form: unknown = null) {
  const m = mountComponent(Page as never, { data, form } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
}
const askForm = (m: Mounted<any>) => m.target.querySelector<HTMLFormElement>('form[data-testid=question-ask]');
const text = (m: Mounted<any>) => m.target.textContent!.replace(/\s+/g, ' ');

describe('the empty page offers the first question', () => {
  it('one titled form that posts to the askQuestion action, a labelled question field and a plain “Ask” button', async () => {
    const m = await mount(noLog());
    const form = askForm(m)!;
    expect(form).not.toBeNull();
    expect(form.method.toLowerCase()).toBe('post');
    expect(form.getAttribute('action')).toBe('?/askQuestion');
    const title = form.querySelector<HTMLInputElement>('input[name=title]')!;
    expect(title.required).toBe(true);
    expect(m.target.querySelector(`label[for="${title.id}"]`)?.textContent?.trim()).toBe('Question');
    const details = form.querySelector<HTMLTextAreaElement>('textarea[name=background]')!;
    expect(m.target.querySelector(`label[for="${details.id}"]`)?.textContent?.trim()).toBe('Details');
    expect(form.querySelector('button[type=submit]')?.textContent?.trim()).toBe('Ask');
    expect(text(m)).toContain('Ask the first question');
  });

  it('sends neither a log nor an App from the page: the action names the App, so the form carries no logLoc', async () => {
    const m = await mount(noLog());
    expect(askForm(m)!.querySelector('[name=logLoc]')).toBeNull();
    expect(askForm(m)!.querySelector('[name=appRef]')).toBeNull();
  });

  it('keeps setting the log up by hand, folded below the ask', async () => {
    const m = await mount(noLog());
    const fold = m.target.querySelector<HTMLDetailsElement>('details[data-testid=question-log-setup-fold]')!;
    expect(fold).not.toBeNull();
    expect(fold.open).toBe(false);
    expect(fold.querySelector('form[data-testid=question-log-setup]')).not.toBeNull();
  });

  it('without the ask (a non-writer), the setup form shows as before and there is no ask form', async () => {
    const m = await mount(noLog({ ask: null }));
    expect(askForm(m)).toBeNull();
    expect(m.target.querySelector('details[data-testid=question-log-setup-fold]')).toBeNull();
    expect(m.target.querySelector('form[data-testid=question-log-setup]')).not.toBeNull();
  });

  it('while impersonating, says questions cannot be asked and offers no form', async () => {
    const m = await mount(noLog({ impersonating: 'Bob' }));
    expect(askForm(m)).toBeNull();
    expect(text(m)).toContain('Questions cannot be asked while impersonating.');
  });
});

describe('a refusal, in words, beside the form', () => {
  it('shows the text as an alert and keeps what was typed', async () => {
    const m = await mount(noLog(), { ask: { error: 'You need write access to the App’s shared memory to ask here.', code: 'QUESTION_FORBIDDEN', values: { title: 'Ship?', background: 'Why' } } });
    expect(askForm(m)!.closest('section')!.querySelector('[role=alert]')?.textContent).toContain('You need write access');
    expect(askForm(m)!.querySelector<HTMLInputElement>('input[name=title]')!.value).toBe('Ship?');
    expect(askForm(m)!.querySelector<HTMLTextAreaElement>('textarea[name=background]')!.value).toBe('Why');
  });

  const noDeciders = { ask: { error: 'No one decides this App’s questions yet.', code: 'QUESTION_NO_DECIDERS', values: { title: 'Ship?', background: '' } } };
  const managed = (viewerManages: boolean) => ({ appDeciders: { kind: 'ok', appId: 'a1', deciders: null, viewerManages } });

  it('QUESTION_NO_DECIDERS, for a manager of the App: links to the Default deciders section on this page and opens its form', async () => {
    const m = await mount(noLog(managed(true)), noDeciders);
    const link = m.target.querySelector<HTMLAnchorElement>('a[data-testid=question-ask-deciders]')!;
    expect(link.getAttribute('href')).toBe('#app-deciders');
    expect(link.textContent?.trim()).toBe('Choose who decides');
    const section = m.target.querySelector('#app-deciders')!;
    expect(section).not.toBeNull();
    expect(section.querySelector('form')).toBeNull();
    link.click();
    await tick(2);
    expect(section.querySelector('form input[name=deciders]')).not.toBeNull();
  });

  it('QUESTION_NO_DECIDERS, for anyone else: no link into a section they cannot change; the App page, where its managers are', async () => {
    for (const over of [managed(false), {}]) {
      const m = await mount(noLog(over), noDeciders);
      const link = m.target.querySelector<HTMLAnchorElement>('a[data-testid=question-ask-deciders]')!;
      expect(link.getAttribute('href')).toBe('/app/apps/a1');
      expect(link.textContent?.trim()).toBe('Go to the App');
    }
  });
});

describe('the ambiguous list', () => {
  const ambiguous = {
    ask: {
      error: 'This App already has other question logs. Choose the one to ask in.', code: 'QUESTION_LOG_AMBIGUOUS',
      values: { title: 'Ship?', background: 'Why' },
      choices: [
        { loc: 'decisions', name: 'Decisions', urn: 'ama:node:acme.com:team:decisions' },
        { loc: 'asks', name: 'Asks', urn: null },
      ],
    },
  };

  it('offers each log as a labelled choice, name then URN, and re-asks with the chosen log and the same question', async () => {
    const m = await mount(noLog(), ambiguous);
    const form = askForm(m)!;
    const radios = [...form.querySelectorAll<HTMLInputElement>('input[type=radio][name=logLoc]')];
    expect(radios.map((r) => r.value)).toEqual(['decisions', 'asks']);
    expect(radios.every((r) => r.required)).toBe(true);
    for (const r of radios) expect(m.target.querySelector(`label[for="${r.id}"]`)).not.toBeNull();
    const chips = [...form.querySelectorAll('[data-testid=question-ask-choice] [title]')].map((e) => e.getAttribute('title'));
    expect(chips).toContain('ama:node:acme.com:team:decisions');
    expect(form.querySelector<HTMLInputElement>('input[name=title]')!.value).toBe('Ship?');
    expect(form.querySelector('button[type=submit]')?.textContent?.trim()).toBe('Ask in this log');
  });

  it('a log with no URN shows none, never an empty chip', async () => {
    const m = await mount(noLog(), ambiguous);
    const choices = [...askForm(m)!.querySelectorAll('[data-testid=question-ask-choice]')];
    expect(choices).toHaveLength(2);
    expect(choices[0].querySelector('[title^="ama:"]')).not.toBeNull();
    expect(choices[1].querySelector('[title^="ama:"]')).toBeNull();
  });
});

describe('the ambiguous refusal with nothing to choose (#3768 BLIND)', () => {
  const unlisted = (memoryId: string | null) => ({
    ask: {
      error: 'This App already has other question logs, but they couldn’t be listed here to choose from.', code: 'QUESTION_LOG_AMBIGUOUS',
      values: { title: 'Ship?', background: 'Why' }, choices: [], memoryId,
    },
  });

  it('offers no empty list and no “Ask in this log”, and links to the shared memory where the logs are', async () => {
    const m = await mount(noLog(), unlisted('m1'));
    const form = askForm(m)!;
    expect(form.querySelector('fieldset')).toBeNull();
    expect(form.querySelector('button[type=submit]')?.textContent?.trim()).not.toBe('Ask in this log');
    const link = m.target.querySelector<HTMLAnchorElement>('a[data-testid=question-ask-memory]')!;
    expect(link).not.toBeNull();
    expect(link.getAttribute('href')).toBe('/app/memories/m1');
    expect(form.querySelector<HTMLInputElement>('input[name=title]')!.value).toBe('Ship?');
  });

  it('with the shared memory unknown, offers no link rather than a dead one', async () => {
    const m = await mount(noLog(), unlisted(null));
    expect(m.target.querySelector('a[data-testid=question-ask-memory]')).toBeNull();
    expect(text(m)).toContain('couldn’t be listed');
  });
});

describe('a refusal that comes back after the page changed under the form (QA P3, AT0.20466.10.1.3)', () => {
  const log = { id: 'l2', urn: 'ama:node:acme.com:team:other-log', name: 'Other log', memoryId: 'm1', prefix: 'O', portalUrl: null, defaultDeciders: [], eligibleDeciders: [], revSeq: 1 };
  const ambiguous = { ask: { error: 'This App already has other question logs. Choose the one to ask in.', code: 'QUESTION_LOG_AMBIGUOUS', values: { title: 'Ship?', background: 'Why' }, choices: [{ loc: 'other-log', name: 'Other log', urn: log.urn }] } };

  it('a log made after the page opened: the alert, the typed question and the choices still show, beside the logs', async () => {
    const m = await mount(noLog({ logs: { kind: 'ok', value: [log] }, setup: null, ask: null }), ambiguous);
    const form = askForm(m)!;
    expect(form).not.toBeNull();
    expect(form.closest('section')!.querySelector('[role=alert]')?.textContent).toContain('other question logs');
    expect(form.querySelector<HTMLInputElement>('input[name=title]')!.value).toBe('Ship?');
    expect([...form.querySelectorAll<HTMLInputElement>('input[type=radio][name=logLoc]')].map((r) => r.value)).toEqual(['other-log']);
    expect(m.target.querySelector('[data-testid=question-log]')).not.toBeNull();
  });

  it('the shared memory gone after the page opened: the refusal still shows, above the setup form', async () => {
    const m = await mount(noLog({ ask: null }), { ask: { error: 'This App has no shared memory to hold its questions.', code: 'QUESTION_APP_NO_SHARED_MEMORY', values: { title: 'Ship?', background: '' }, choices: null } });
    expect(askForm(m)!.closest('section')!.querySelector('[role=alert]')?.textContent).toContain('no shared memory');
    expect(m.target.querySelector('form[data-testid=question-log-setup]')).not.toBeNull();
  });

  it('with no refusal and no ask offered, there is still no ask form once a log exists', async () => {
    const m = await mount(noLog({ logs: { kind: 'ok', value: [log] }, setup: null, ask: null }));
    expect(askForm(m)).toBeNull();
  });
});

