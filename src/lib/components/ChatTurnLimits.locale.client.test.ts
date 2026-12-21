/**
 * portal#3511 item 6 and portal#3520: the editor's copy goes through the real `t()` and follows the language, and the one number it formats
 * (a time maximum said in seconds) follows the locale. The dictionary is the test locale `$lib/test/i18n-dictionary` provides: an id with an
 * entry shows the entry, so a string that is a literal, or whose id was changed, does not show it and the pin goes red.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { localeProbe } from '$lib/test/locale-probe.svelte';
import { clearDictionary, dictionary, withDictionary } from '$lib/test/i18n-dictionary';
import ChatTurnLimits from './ChatTurnLimits.svelte';

// The real `t()` through the dictionary; the probe only adds a reactive tag, so a label computed once at mount does not follow it.
vi.mock('$lib/i18n/t', async (importOriginal) => {
  const withDict = (await import('$lib/test/i18n-dictionary')).withDictionary(await importOriginal());
  const { localeProbe: probe } = await import('$lib/test/locale-probe.svelte');
  return { ...withDict, t: (id: string, d: string, v?: Record<string, string | number | null | undefined>) => withDict.t(id, d, v) + probe.tag };
});

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { localeProbe.tag = ''; clearDictionary(); while (mounted.length) mounted.pop()!.unmount(); });
async function mountEditor(props: Record<string, unknown> = {}) {
  const m = mountComponent(ChatTurnLimits as never, { ownerId: 'a1', settings: null, maximums: null, action: '?/x', ...props } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  return m.target;
}
const help = (root: HTMLElement, k: string) => root.querySelector(`#chatTurnLimit-${k}Help`)!.textContent!;

describe('ChatTurnLimits copy (portal#3511, portal#3520)', () => {
  it('shows the locale\'s entry for the label, the unit, the maximum and the button, not the English default', async () => {
    dictionary['chat-turn-limits.input-chars'] = 'Längste Nachricht';
    dictionary['chat-turn-limits.unit.characters'] = 'Zeichen';
    dictionary['chat-turn-limits.maximum'] = 'Höchstwert der Plattform {n}';
    dictionary['chat-turn-limits.save'] = 'Speichern';
    const root = await mountEditor({ maximums: { inputChars: 8000 } });
    expect(root.querySelector('label[for="chatTurnLimit-inputChars"]')!.textContent).toBe('Längste Nachricht');
    expect(help(root, 'inputChars')).toBe('Zeichen · Höchstwert der Plattform 8000');
    expect(root.querySelector('button[type="submit"]')!.textContent!.trim()).toBe('Speichern');
  });
  it('shows the English default when the locale has no entry', async () => {
    const root = await mountEditor({ maximums: { inputChars: 8000 } });
    expect(root.querySelector('label[for="chatTurnLimit-inputChars"]')!.textContent).toBe('Longest message');
    expect(help(root, 'inputChars')).toBe('characters · Platform maximum 8000');
  });
  it('re-renders when the language changes', async () => {
    const root = await mountEditor();
    expect(root.querySelector('label[for="chatTurnLimit-inputChars"]')!.textContent).toBe('Longest message');
    localeProbe.tag = ' [fr]';
    flushSync();
    expect(root.querySelector('label[for="chatTurnLimit-inputChars"]')!.textContent).toBe('Longest message [fr]');
    expect(help(root, 'inputChars')).toMatch(/characters \[fr\]/);
  });
});

describe('a time maximum said in seconds (portal#3520)', () => {
  it('comes from a t() key: a locale words and orders it as it needs to', async () => {
    dictionary['chat-turn-limits.maximum-time'] = '{seconds} Sek. ({ms} ms)';
    const root = await mountEditor({ locale: 'de-DE', maximums: { requestMs: 60000 } });
    expect(help(root, 'requestMs')).toBe('milliseconds · Platform maximum 60 Sek. (60000 ms)');
  });
  it('writes the number the way the locale does: a decimal comma for German, a point for English', async () => {
    const de = await mountEditor({ locale: 'de-DE', maximums: { modelCallMs: 1500 } });
    expect(help(de, 'modelCallMs')).toBe('milliseconds · Platform maximum 1500 (1,5 s)');
    const en = await mountEditor({ locale: 'en-US', maximums: { modelCallMs: 1500 } });
    expect(help(en, 'modelCallMs')).toBe('milliseconds · Platform maximum 1500 (1.5 s)');
  });
  it('without a locale it writes English, the page\'s declared language, whatever the runtime\'s own is', async () => {
    const root = await mountEditor({ maximums: { modelCallMs: 1500 } });
    expect(help(root, 'modelCallMs')).toBe('milliseconds · Platform maximum 1500 (1.5 s)');
  });
  it('says a whole number of seconds without a fraction, and at most one decimal', async () => {
    const root = await mountEditor({ locale: 'en-US', maximums: { modelCallMs: 45000, requestMs: 1250 } });
    expect(help(root, 'modelCallMs')).toBe('milliseconds · Platform maximum 45000 (45 s)');
    expect(help(root, 'requestMs')).toBe('milliseconds · Platform maximum 1250 (1.3 s)');
  });
  it('is said for the two time limits only', async () => {
    const root = await mountEditor({ locale: 'de-DE', maximums: { inputChars: 8000 } });
    expect(help(root, 'inputChars')).toBe('characters · Platform maximum 8000');
  });
});
