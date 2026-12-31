/**
 * portal#3779 (follow-up of #3763/#3774): the "N+" on the question page's nav says the count may be higher than shown. A `title` on a
 * non-focusable span reaches neither keyboard nor touch, so the label is focusable and described by a text a screen reader reads.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import pageSource from '../../routes/app/memories/[id]/nodes/[nodeId]/+page.svelte?raw';
import Count from './QuestionNavCount.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const mount = async (nav: Record<string, unknown>) => {
  const m = mountComponent(Count as never, { nav } as never) as Mounted<any>;
  mounted.push(m); await tick(2); return m;
};
const described = (el: Element) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
  .map((id) => el.ownerDocument.getElementById(id)?.textContent?.trim() ?? '').join(' ');

describe('the count on the question nav', () => {
  it('a count past the page is focusable and described by what the plus means', async () => {
    const m = await mount({ position: 2, total: 200, more: true });
    const label = m.target.querySelector<HTMLElement>('[data-testid=question-nav-count]')!;
    expect(label.textContent!.trim()).toBe('2 of 200+ unanswered');
    expect(label.getAttribute('tabindex')).toBe('0');
    expect(described(label)).toBe('The real number may be higher than this one.');
  });
  it('the description is for a screen reader and is not shown twice', async () => {
    const m = await mount({ position: null, total: 200, more: true });
    const id = m.target.querySelector('[data-testid=question-nav-count]')!.getAttribute('aria-describedby')!;
    expect(m.target.querySelector(`#${id}`)!.className).toContain('sr-only');
  });
  it('an exact count is plain text: not focusable, nothing to describe', async () => {
    const m = await mount({ position: 2, total: 5, more: false });
    const label = m.target.querySelector<HTMLElement>('[data-testid=question-nav-count]')!;
    expect(label.textContent!.trim()).toBe('2 of 5 unanswered');
    expect(label.hasAttribute('tabindex')).toBe(false);
    expect(label.hasAttribute('aria-describedby')).toBe(false);
    expect(m.target.querySelector('.sr-only')).toBeNull();
  });
});

describe('the node page uses it', () => {
  it('shows the nav count through the component, and no longer through a title on a plain span', () => {
    expect(pageSource).toMatch(/<QuestionNavCount\s+\{nav\}\s*\/>/);
    expect(pageSource).not.toMatch(/title=\{questionNavHint/);
    expect(pageSource).not.toMatch(/\{questionNavLabel\(nav\)\}/);
  });
});
