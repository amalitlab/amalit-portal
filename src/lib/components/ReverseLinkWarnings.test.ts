import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import ReverseLinkWarnings from './ReverseLinkWarnings.svelte';
import { REVERSE_EXISTS, REVERSE_MORE } from '$lib/reverse-link-advice';

const html = (advice: Parameters<typeof render<typeof ReverseLinkWarnings>>[1] extends { props: infer P } | undefined ? P : never) => render(ReverseLinkWarnings, { props: advice }).body;
const EDGE = 'ama:edge:acme.com:kb:notes:a';

describe('portal#3310 ReverseLinkWarnings', () => {
  it('says nothing for no advice', () => {
    expect(html({ advice: [] })).not.toContain('reverse-link-warnings');
  });
  it('shows the server text, the remedy and the existing link\'s URN', () => {
    const out = html({ advice: [{ code: REVERSE_EXISTS, text: 'Opposite link exists.', remedy: 'Keep one direction.', edgeUrn: EDGE }] });
    expect(out).toContain('Opposite link exists.');
    expect(out).toContain('Keep one direction.');
    expect(out).toContain(EDGE);
  });
  it('a warning with no URN draws no chip', () => {
    const out = html({ advice: [{ code: REVERSE_EXISTS, text: 'Opposite link exists.', remedy: null, edgeUrn: null }] });
    expect(out).toContain('Opposite link exists.');
    expect(out).not.toContain('ama:edge');
    expect(out).not.toMatch(/<code[^>]*>\s*<\/code>/);
  });
  it('the more line is its text alone: no chip, no count', () => {
    const out = html({ advice: [{ code: REVERSE_MORE, text: 'More links have one.', remedy: 'Check the others.', edgeUrn: null }] });
    expect(out).toContain('More links have one.');
    expect(out).not.toMatch(/\d+ more/);
  });

  // portal#3808: the remedy is the only line that says what to do.
  const two = (r1: string | null, r2: string | null) => html({ advice: [
    { code: REVERSE_EXISTS, text: 'First link has an opposite.', remedy: r1, edgeUrn: 'ama:edge:acme.com:kb:notes:a-b:relates-to-first-one' },
    { code: REVERSE_EXISTS, text: 'Second link has an opposite.', remedy: r2, edgeUrn: 'ama:edge:acme.com:kb:notes:c-d:relates-to-second-one' },
  ] });
  const occurrences = (out: string, needle: string) => out.split(needle).length - 1;
  it('shows an identical remedy once, under the list', () => {
    const out = two('Keep one direction.', 'Keep one direction.');
    expect(occurrences(out, 'Keep one direction.')).toBe(1);
    expect(out.indexOf('Keep one direction.')).toBeGreaterThan(out.lastIndexOf('</ul>'));
  });
  it('keeps each remedy with its link when the remedies differ', () => {
    const out = two('Keep the first.', 'Keep the second.');
    expect(occurrences(out, 'Keep the first.')).toBe(1);
    expect(occurrences(out, 'Keep the second.')).toBe(1);
    expect(out.indexOf('Keep the first.')).toBeLessThan(out.lastIndexOf('</ul>'));
  });
  // portal#3816: the per-link remedy is the same instruction line as the shared one, so it reads at body size, not as small faded print.
  it('sets each per-link remedy at body size with no opacity when the remedies differ', () => {
    const out = two('Keep the first.', 'Keep the second.');
    for (const remedy of ['Keep the first.', 'Keep the second.']) {
      const tag = out.match(new RegExp(`<p[^>]*>\\s*${remedy.replace('.', '\\.')}`))?.[0] ?? '';
      expect(tag, remedy).toContain('text-sm');
      expect(tag, remedy).not.toContain('text-xs');
      expect(tag, remedy).not.toContain('opacity');
    }
  });
  // portal#3816: with one remedy among the links there is one distinct remedy, so it is the shared one: it shows once, under the list
  // (not under the link that carries it). The name says what the test checks.
  it('one link with a remedy, one without: the only remedy shows once, under the list', () => {
    const out = two('Keep one direction.', null);
    expect(occurrences(out, 'Keep one direction.')).toBe(1);
    expect(out.indexOf('Keep one direction.')).toBeGreaterThan(out.lastIndexOf('</ul>'));
  });
  it('sets the remedy at body size with no opacity, in light and dark', () => {
    const out = two('Keep one direction.', 'Keep one direction.');
    const tag = out.match(/<p[^>]*>\s*Keep one direction\./)?.[0] ?? '';
    expect(tag).toContain('text-sm');
    expect(tag).not.toContain('text-xs');
    expect(tag).not.toContain('opacity');
  });
  it('lets the chip wrap, so the end of each URN that tells the links apart is shown', () => {
    const out = two('Keep one direction.', 'Keep one direction.');
    expect(out).not.toContain('line-clamp-1');
    expect(out).toContain('whitespace-normal');
    expect(out.replace(/<wbr\s*\/?>/g, '')).toContain('relates-to-first-one');
    expect(out.replace(/<wbr\s*\/?>/g, '')).toContain('relates-to-second-one');
  });
});
