/**
 * portal#3727: the assembled spec document is one Markdown string built from a feature's specs and the links between them, so the page
 * cannot tell which part came from which memory. Where text cannot be told apart, every image in it is the text written, whatever any
 * memory's switch says (Victor's condition, hrn:node:hadronmemory.com:specs:cor:dmo:060:01): no setting is read for it, and the view has
 * no way to be told otherwise. A remote image makes no request.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import SpecDocumentView from './SpecDocumentView.svelte';

const REMOTE = 'https://tracker.example/beacon.png?who=reader';
const RAW = 'https://tracker.example/raw.gif';
const MD = `<a id="cor-agt-110"></a>\n\n## Part\n\nsee ![remote](${REMOTE}) and <img src="${RAW}" alt="raw"> and [a link](https://example.com) done\n`;

afterEach(() => { document.body.innerHTML = ''; });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('the spec document view shows no image (#3727)', () => {
  it('a remote image, in Markdown or written as HTML, is the text written: no <img>, no source, no request', async () => {
    const m = mountComponent(SpecDocumentView as never, { markdown: MD, loc: 'cor:agt:110', name: 'A' } as never);
    try {
      await tick(); await tick(); flushSync();
      expect(m.target.querySelectorAll('img, [src], [srcset]')).toHaveLength(0);
      expect(m.target.textContent).toContain(`![remote](${REMOTE})`);
      expect(m.target.textContent).toContain(`<img src="${RAW}"`);
      expect(m.target.querySelector('a[href="https://example.com"]')).not.toBeNull();
    } finally {
      m.unmount();
    }
  });

  it('it does not accept an images prop: there is nothing to turn on, because there is no memory to ask', async () => {
    const m = mountComponent(SpecDocumentView as never, { markdown: MD, loc: 'cor:agt:110', name: 'A', images: true } as never);
    try {
      await tick(); await tick(); flushSync();
      expect(m.target.querySelectorAll('img, [src], [srcset]')).toHaveLength(0);
    } finally {
      m.unmount();
    }
  });
});
