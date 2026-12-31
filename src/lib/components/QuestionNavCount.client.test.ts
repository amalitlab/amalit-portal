/**
 * portal#3779 / #3784: the "N+" on the question page's nav says the count may be higher than shown. A `title` reaches neither keyboard
 * nor touch, and a focus ring with no text shows a sighted keyboard reader nothing. So when the log is longer than the page the
 * hint is a small visible line under the count: no interaction, no extra focus stop, read in order by a screen reader.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import componentSource from './QuestionNavCount.svelte?raw';
import pageSource from '../../routes/app/memories/[id]/nodes/[nodeId]/+page.svelte?raw';
import Count from './QuestionNavCount.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const mount = async (nav: Record<string, unknown>) => {
  const m = mountComponent(Count as never, { nav } as never) as Mounted<any>;
  mounted.push(m); await tick(2); return m;
};
const HINT = 'The real number may be higher than this one.';
const count = (m: Mounted<any>) => m.target.querySelector<HTMLElement>('[data-testid=question-nav-count]')!;
const hint = (m: Mounted<any>) => m.target.querySelector<HTMLElement>('[data-testid=question-nav-hint]');

describe('the count on the question nav', () => {
  it('a count past the page shows what the plus means as visible text under it', async () => {
    const m = await mount({ position: 2, total: 200, more: true });
    expect(count(m).textContent!.trim()).toBe('2 of 200+ unanswered');
    expect(hint(m)!.textContent!.trim()).toBe(HINT);
    expect(hint(m)!.className).not.toContain('sr-only');
    expect(hint(m)!.className).not.toContain('hidden');
  });
  it('the hint comes right after the count in reading order, in the same block, so a screen reader reads both', async () => {
    const m = await mount({ position: null, total: 200, more: true });
    expect(count(m).nextElementSibling).toBe(hint(m));
    expect(count(m).parentElement).toBe(hint(m)!.parentElement);
  });
  it('nothing needs hover, focus or a tap: no tabindex, no title, no aria-describedby, no hidden twin', async () => {
    const m = await mount({ position: 2, total: 200, more: true });
    for (const el of [count(m), hint(m)!]) {
      expect(el.hasAttribute('tabindex')).toBe(false);
      expect(el.hasAttribute('title')).toBe(false);
      expect(el.hasAttribute('aria-describedby')).toBe(false);
    }
    expect(m.target.querySelector('.sr-only')).toBeNull();
    expect(m.target.querySelector('[id]')).toBeNull();
  });
  it('an exact count is plain text with no hint', async () => {
    const m = await mount({ position: 2, total: 5, more: false });
    expect(count(m).textContent!.trim()).toBe('2 of 5 unanswered');
    expect(hint(m)).toBeNull();
    expect(count(m).hasAttribute('tabindex')).toBe(false);
  });
});

describe('what a reader gets (#3787 LOCAL)', () => {
  it('the hint is exposed to a screen reader: neither it nor anything above it is aria-hidden or hidden', async () => {
    const m = await mount({ position: 2, total: 200, more: true });
    for (let el: Element | null = hint(m); el && el !== m.target.parentElement; el = el.parentElement) {
      expect(el.getAttribute('aria-hidden'), el.tagName).not.toBe('true');
      expect(el.hasAttribute('hidden'), el.tagName).toBe(false);
    }
  });
  it('the hint is drawn under the count, not above it: the block stacks in source order (no reverse)', () => {
    const markup = componentSource.split('</script>')[1] ?? '';
    expect(markup).toMatch(/flex flex-col /);
    expect(markup).not.toMatch(/flex-col-reverse|order-/);
  });
  it('the hint is as readable as the count: the same grey as the count in both themes, not a lighter one', () => {
    const markup = componentSource.split('</script>')[1] ?? '';
    const tone = (testid: string) => markup.split('\n').find((l) => l.includes(testid))?.match(/text-zinc-\d+ dark:text-zinc-\d+/)?.[0];
    expect(tone('question-nav-hint')).toBeDefined();
    expect(tone('question-nav-hint')).toBe(tone('question-nav-count'));
  });
});

describe('the component keeps nothing that needs a screen reader check, an id or a lint exception', () => {
  it('has no random id, no tabindex and no svelte-ignore', () => {
    const markup = componentSource.split('</script>')[1] ?? '';
    expect(componentSource).not.toMatch(/Math\.random|svelte-ignore|\$props\.id/);
    expect(markup).not.toMatch(/tabindex|aria-describedby|sr-only|title=|\bid=/);
    expect(markup).toContain('question-nav-hint');
  });
});

describe('the node page uses it', () => {
  it('lets the nav row wrap and keeps each button on one line, so a hint under the count cannot squeeze Previous / Next onto two lines on a phone', () => {
    const nav = pageSource.match(/<nav[^>]*data-testid="question-nav"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
    expect(nav).toMatch(/class="flex flex-wrap items-center/);
    const buttons = nav.match(/<(?:a|span)[^>]*class="[^"]*rounded-md border[^"]*"/g) ?? [];
    expect(buttons).toHaveLength(4);
    for (const b of buttons) expect(b).toContain('whitespace-nowrap');
  });
  it('shows the nav count through the component, and no longer through a title on a plain span', () => {
    expect(pageSource).toMatch(/<QuestionNavCount\s+\{nav\}\s*\/>/);
    expect(pageSource).not.toMatch(/title=\{questionNavHint/);
    expect(pageSource).not.toMatch(/\{questionNavLabel\(nav\)\}/);
  });
});
