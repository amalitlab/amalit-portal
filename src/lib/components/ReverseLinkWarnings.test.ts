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
});
