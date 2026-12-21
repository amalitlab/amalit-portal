import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SentByAppCaption from './SentByAppCaption.svelte';

const html = (mark: { appName: string | null; forYou: boolean } | null | undefined) =>
  render(SentByAppCaption, { props: { mark } }).body;

describe('SentByAppCaption (portal#3533)', () => {
  it('names the App and the viewer', () => {
    expect(html({ appName: 'Helper', forYou: true })).toContain('Sent by Helper for you');
  });
  it('says someone, never a member, for another person', () => {
    const out = html({ appName: 'Helper', forYou: false });
    expect(out).toContain('Sent by Helper for someone');
    expect(out).not.toMatch(/member/i);
  });
  it('falls back to "an App" with no name, and shows nothing like an id', () => {
    expect(html({ appName: null, forYou: false })).toContain('Sent by an App for someone');
    expect(html({ appName: null, forYou: true })).toContain('Sent by an App for you');
  });
  it('renders nothing for no mark', () => {
    expect(html(null).replace(/<!--.*?-->/g, '').trim()).toBe('');
    expect(html(undefined).replace(/<!--.*?-->/g, '').trim()).toBe('');
  });
  it('escapes an App name', () => {
    const out = html({ appName: '<img src=x onerror=1>', forYou: true });
    expect(out).not.toContain('<img');
  });
});
