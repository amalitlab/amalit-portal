/**
 * portal#3809: the notice as an overlay (a drawn connection's advice over the canvas, so the canvas does not move) and its Dismiss.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import ReverseLinkWarnings from './ReverseLinkWarnings.svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { REVERSE_EXISTS, type ReverseLinkAdvice } from '$lib/reverse-link-advice';
import { adviceProps } from '$lib/test/reverseAdviceProps.svelte';

const item = (n: string): ReverseLinkAdvice => ({ code: REVERSE_EXISTS, text: `Opposite ${n}.`, remedy: 'Keep one.', edgeUrn: `ama:edge:acme.com:kb:notes:${n}` });
const open: Array<Mounted<never>> = [];
afterEach(() => { while (open.length) open.pop()!.unmount(); });
const mountIt = (props: ReturnType<typeof adviceProps>) => { const m = mountComponent(ReverseLinkWarnings, props as never); open.push(m as never); return m; };
const box = (m: { target: HTMLElement }) => m.target.querySelector('[data-testid="reverse-link-warnings"]');
const dismiss = (m: { target: HTMLElement }) => [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Dismiss') as HTMLButtonElement | undefined;

describe('ReverseLinkWarnings overlay', () => {
  it('an overlay is out of the page flow: its region is absolutely positioned and the box has no block margin', () => {
    const m = mountIt(adviceProps([item('a')], true));
    const region = m.target.querySelector('[role="status"]')!;
    expect(region.className).toContain('absolute');
    expect(box(m)!.className).not.toContain('mb-3');
    expect(box(m)!.textContent).toContain('Opposite a.');
  });
  it('the in-flow notice is unchanged: no overlay class, no Dismiss', () => {
    const m = mountIt(adviceProps([item('a')], false));
    expect(m.target.querySelector('[role="status"]')!.className).not.toContain('absolute');
    expect(box(m)!.className).toContain('mb-3');
    expect(dismiss(m)).toBeUndefined();
  });
  it('Dismiss hides the notice; a different answer shows it again', () => {
    const props = adviceProps([item('a')], true);
    const m = mountIt(props);
    dismiss(m)!.click(); flushSync();
    expect(box(m)).toBeNull();
    props.advice = [item('a')]; flushSync(); // the same answer in a new array stays dismissed
    expect(box(m)).toBeNull();
    props.advice = [item('b')]; flushSync(); // another link
    expect(box(m)!.textContent).toContain('Opposite b.');
  });
});
