/**
 * portal#3632 — the cast dialog's Name input is described by the preview region as well as its help or error,
 * so a screen reader reaching the field is told what the cast would call the worker.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the cast Name input (portal#3632)', () => {
  const page = readFileSync('src/routes/app/apps/[appId]/+page.svelte', 'utf8');
  const input = page.slice(page.indexOf('id="castName"'), page.indexOf('<CastNamePreview'));

  it('names the preview region in aria-describedby, next to its help or error', () => {
    expect(input).toContain("aria-describedby={`${castWorkerNameError ? 'castNameError' : 'castNameHelp'} castNamePreview`}");
  });

  it('keeps the preview sentence one message with a {name} placeholder, so word order is the translator\'s', () => {
    const component = readFileSync('src/routes/app/apps/[appId]/CastNamePreview.svelte', 'utf8');
    expect(component).toContain("'This worker will be called {name}'");
  });
});
