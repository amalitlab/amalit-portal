// portal#3552: the words of a described grant are shown, as text and apart from the requester's reason.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import GrantRecord from './GrantRecord.svelte';
import { fixtureGrant } from './grants.fixture';

const HOSTILE = '<img src=x onerror="alert(1)"> "double" \'single\' back\\slash\nsecond line </blockquote><b>bold</b>';
const described = { ...fixtureGrant, action: 'act.described', values: { act: HOSTILE }, reason: 'because I asked' };
let m: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { m?.unmount(); m = undefined; });
const mount = (grant: unknown, extra: Record<string, unknown> = {}) => {
  m = mountComponent(GrantRecord as never, { grant, holder: { id: 'w', name: 'Worker One' }, ...extra } as never);
  flushSync();
  return m!.target;
};
const open = (t: HTMLElement) => {
  [...t.querySelectorAll('button')].find((b) => b.textContent?.includes('Grant details'))!.click();
  flushSync();
};
const words = (t: HTMLElement) => [...t.querySelectorAll('[data-testid="described-words"]')];

describe('a described grant on the App grants page', () => {
  it('shows the exact words in the row, as text, before Approve is pressed', () => {
    const t = mount(described);
    expect(words(t)).toHaveLength(1);
    expect(words(t)[0].textContent).toBe(HOSTILE);
    expect(t.querySelector('img, b')).toBeNull();
    // A line feed is kept as written: the block wraps pre-formatted text (jsdom has no layout to measure).
    expect(words(t)[0].className).toContain('whitespace-pre-wrap');
    expect(t.textContent).toContain('Described in words');
  });

  it('says the holder, not Amalit, judges, and implies no enforcement or added permission', () => {
    const text = mount(described).textContent!;
    expect(text).toMatch(/Whoever holds this grant, not Amalit, decides whether an act fits/);
    expect(text).toMatch(/adds no permission the server enforces/);
    expect(text).not.toMatch(/blocks|prevents|enforces the words|only allows/i);
  });

  it('shows them again in the details, with the requester\'s reason labelled and apart', () => {
    const t = mount(described);
    open(t);
    expect(words(t)).toHaveLength(2);
    expect(words(t)[1].textContent).toBe(HOSTILE);
    // The caption stays on the row, where no label stands beside it; the details already label the value.
    expect(t.textContent!.split('Described in words').length - 1).toBe(1);
    expect(t.textContent).toContain('Requester’s reason');
    expect(t.textContent).toContain('because I asked');
    expect(words(t).every((w) => !w.textContent!.includes('because I asked'))).toBe(true);
    // Not the raw JSON, which would print the line feed as \n.
    expect(t.textContent).not.toContain('{"act"');
    expect(t.textContent).not.toContain('"act":');
  });

  it('keeps the use limit and the end date in the details', () => {
    const t = mount({ ...described, maxUses: 3, useCount: 1, expiresAt: '2027-01-01T00:00:00Z' });
    open(t);
    expect(t.textContent).toContain('Use limit');
    expect(t.textContent).toContain('2027-01-01T00:00:00Z');
  });
});

describe('words that cannot be read, and direction-changing characters', () => {
  it('a described grant with unreadable words says so, with the label and the line, never raw JSON', () => {
    for (const values of [{ act: 5 }, { act: '' }, {}, null]) {
      const t = mount({ ...described, values });
      expect(words(t), JSON.stringify(values)).toHaveLength(0);
      expect(t.querySelector('[data-testid="described-words-unavailable"]')).not.toBeNull();
      expect(t.textContent).toContain('Described in words');
      expect(t.textContent).toMatch(/not Amalit, decides/);
      expect(t.textContent).not.toContain('Values:');
      m!.unmount();
    }
  });

  it('shows the words of an active grant too, and keeps a right-to-left override inside the block', () => {
    const bidi = 'read \u202Efdp.exe the logs';
    const t = mount({ ...described, values: { act: bidi }, allows: true, activatedAt: '2026-12-01T00:00:00Z' });
    expect(words(t)[0].textContent).toBe(bidi);
    expect(words(t)[0].getAttribute('dir')).toBe('auto');
    expect(words(t)[0].className).toContain('unicode-bidi:isolate');
  });
});

describe('a node-ref grant is unchanged', () => {
  it('still shows its values as JSON and no described wording', () => {
    const t = mount(fixtureGrant);
    expect(words(t)).toHaveLength(0);
    expect(t.textContent).not.toContain('Described in words');
    expect(t.textContent).not.toContain('not Amalit, decides');
    expect(t.textContent).toContain('{"entryNode":"node-example"}');
    open(t);
    expect(t.textContent).toContain('"entryNode": "node-example"');
  });
});
