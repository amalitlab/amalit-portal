/** portal#3712 — the question card's explanations are markdown, and nothing the author typed is hidden. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import QuestionCard from './QuestionCard.svelte';
import type { QuestionCardView } from '$lib/questions/types';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.restoreAllMocks(); });

const person = (n: string) => ({ id: `id-${n}`, handle: n, name: n.toUpperCase() });
const base: QuestionCardView = {
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which **one**?', background: null, whyNow: null,
  priority: 'NORMAL', tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 7, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: '2026-11-18T10:00:00Z', answeredAt: null,
  options: [{ key: 'A', label: 'Option **A**', whyChoose: null, whyNot: null, risks: null }],
  recommendation: null, noRecommendationReason: null,
  answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  viewerId: null, impersonating: false, deciders: [person('holger')], assignee: null, effectiveAssignee: null, askedBy: { user: null, worker: person('marco'), app: null }, withdrawn: null, private: false,
};
function mountCard(q: Partial<QuestionCardView>) {
  const m = mountComponent(QuestionCard as never, { question: { ...base, ...q }, canAct: true, result: null, approval: null } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target;
}

const RICH = 'Intro with **bold** and `inline`.\n\n- first\n- second\n\n```sh\ngit push origin main\n```';

describe('question card markdown (#3712)', () => {
  it('formats a background: list, bold, inline code and a fenced code block', () => {
    const el = mountCard({ background: RICH });
    const box = el.querySelector('[data-testid=question-markdown]')!;
    expect(box.querySelector('strong')!.textContent).toBe('bold');
    expect(box.querySelectorAll('li')).toHaveLength(2);
    expect(box.querySelector('p code')!.textContent).toBe('inline');
    expect(box.querySelector('pre code')!.textContent).toBe('git push origin main\n');
  });

  it('formats an option\'s why choose, why not and risks', () => {
    const el = mountCard({ options: [{ key: 'A', label: 'A', whyChoose: 'it is **fast**', whyNot: 'needs `sudo`', risks: '- a\n- b' }] });
    const option = el.querySelector('[data-testid=question-option]')!;
    expect(option.querySelector('strong')!.textContent).toBe('fast');
    expect(option.querySelector('code')!.textContent).toBe('sudo');
    expect(option.querySelectorAll('li')).toHaveLength(2);
    expect(option.textContent).toContain('Why choose');
  });

  it('formats why now, the recommendation reason and the reason for no recommendation', () => {
    const now = mountCard({ whyNow: 'before **Friday**' });
    expect(now.querySelector('[data-testid=question-markdown] strong')!.textContent).toBe('Friday');
    const rec = mountCard({ recommendation: { key: 'A', reason: 'it is `cheap`', by: { user: null, worker: person('marco'), app: null } } });
    expect(rec.querySelector('[data-key=A] code')!.textContent).toBe('cheap');
    const none = mountCard({ noRecommendationReason: 'a **toss-up**' });
    expect(none.textContent).toContain('No recommendation:');
    expect(none.querySelector('strong')!.textContent).toBe('toss-up');
  });

  it('leaves an option label and a typed answer as typed', () => {
    const answer = { kind: 'ANSWER', key: 'A', text: 'I pick **x**', reason: null, at: '2026-11-18T11:00:00Z', via: 'PORTAL', by: person('holger') };
    const el = mountCard({ state: 'DECIDED', answered: true, answer: answer as never, answers: [answer as never] });
    expect(el.textContent).toContain('Option **A**');
    expect(el.querySelector('[data-testid=question-answer]')!.textContent).toContain('I pick **x**');
    expect(el.querySelector('[data-testid=question-answer] strong')).toBeNull();
  });

  it('shows a comment, a script tag and a remote image as text; nothing runs and no image is requested', () => {
    const requested: string[] = [];
    const Original = globalThis.Image;
    vi.spyOn(globalThis, 'Image').mockImplementation(function (this: HTMLImageElement) {
      const img = new Original();
      Object.defineProperty(img, 'src', { set: (v: string) => requested.push(v), get: () => '' });
      return img;
    } as never);
    (window as unknown as { ran?: boolean }).ran = false;
    const el = mountCard({
      background: 'Pick one.\n\n<!-- option A also grants deploys -->\n\n<script>window.ran = true</script>\n\n![chart](https://tracker.example/p.png)\n',
    });
    const text = el.querySelector('[data-testid=question-markdown]')!.textContent!;
    expect(text).toContain('<!-- option A also grants deploys -->');
    expect(text).toContain('<script>window.ran = true</script>');
    expect(text).toContain('![chart](https://tracker.example/p.png)');
    expect(el.querySelector('script, img, iframe')).toBeNull();
    expect((window as unknown as { ran?: boolean }).ran).toBe(false);
    expect(requested).toEqual([]);
  });

  it('shows an unused link definition as the text written', () => {
    const el = mountCard({ background: 'Body.\n\n[x]: https://example.com/a "the hidden words"' });
    expect(el.querySelector('[data-testid=question-markdown]')!.textContent).toContain('the hidden words');
  });

  it('keeps single line breaks', () => {
    const el = mountCard({ background: 'line one\nline two' });
    expect(el.querySelector('[data-testid=question-markdown] p br')).not.toBeNull();
  });

  it('opens a link in a new tab without the opener, and drops a javascript: link', () => {
    const el = mountCard({ background: '[ok](https://example.com) and [bad](javascript:alert(1))' });
    const links = [...el.querySelectorAll('[data-testid=question-markdown] a[href]')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com']);
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('wraps long lines instead of scrolling the page: the box breaks anywhere and a code block scrolls itself', () => {
    const box = mountCard({ background: 'x' }).querySelector('[data-testid=question-markdown]')!;
    expect(box.className).toContain('[overflow-wrap:anywhere]');
    expect(box.className).toContain('prose-pre:overflow-x-auto');
  });

  it('a plain one-line background reads as it did', () => {
    const el = mountCard({ background: 'Just a sentence.' });
    expect(el.querySelector('[data-testid=question-markdown]')!.textContent!.trim()).toBe('Just a sentence.');
  });
});
