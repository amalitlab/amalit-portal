/**
 * #1493 CHECKED P: `[[ama:node:…|label]]` renders as a followable link on the
 * chat / comment / briefing surfaces, through the real render + DOMPurify path.
 */
import { describe, expect, it } from 'vitest';
import DOMPurify from 'dompurify';
import { renderChatMarkdown } from './chat-markdown';
import { sanitizeChatHtml } from './authored-html';

const URN = 'ama:node:hadronmemory.com:hadron-dev-team-shared:chats:team:messages:8190-788d5a09-vera';
const render = (src: string) => DOMPurify.sanitize(renderChatMarkdown(src));

describe('renderChatMarkdown (#1493)', () => {
  it('renders [[urn|label]] as a resolver-route link with the label as text', () => {
    const html = render(`see [[${URN}|team chat #8190]] for context`);
    const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a')!;
    expect(a.textContent).toBe('team chat #8190');
    expect(a.getAttribute('href')).toBe(`/app/u/${URN}`);
  });

  it('falls back to the URN as link text when there is no label', () => {
    const html = render(`[[${URN}]]`);
    const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a')!;
    expect(a.textContent).toBe(URN);
    expect(a.getAttribute('href')).toBe(`/app/u/${URN}`);
  });

  it('also accepts the v1 :: form', () => {
    const v1 = 'ama:node:hadronmemory.com::hadron-portal::findings:x';
    const a = new DOMParser().parseFromString(render(`[[${v1}|f]]`), 'text/html').querySelector('a')!;
    expect(a.getAttribute('href')).toMatch(/^\/app\/u\/ama:node:/);
    expect(a.textContent).toBe('f');
  });

  it('leaves a bare [[loc]] as plain text', () => {
    const html = render('see [[some:loc]] and [[other|label]]');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('wikilink');
    expect(html).toContain('[[some:loc]]');
    expect(html).toContain('[[other|label]]');
  });

  it.each([
    ['unprefixed v1', '[[acme.com::memory::note|label]]'],
    ['unprefixed v2', '[[acme.com:memory:note|label]]'],
    ['unprefixed v1 no label', '[[acme.com::memory::note]]'],
  ])('leaves an %s target as text (only ama:node: is claimed)', (_n, src) => {
    const html = render(`see ${src}`);
    expect(html).not.toContain('<a');
    expect(html).not.toContain('wikilink');
    expect(html).toContain(src);
  });

  it('never lets a label inject HTML or a javascript: href', () => {
    const html = render(`[[${URN}|<img src=x onerror=alert(1)>]]`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // The label is escaped to inert text: no element, no handler attribute.
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('[onerror]')).toBeNull();
    const a = doc.querySelector('a')!;
    expect(a.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(a.getAttribute('href')).toBe(`/app/u/${URN}`);

    const js = render('[[javascript:alert(1)|x]] [x](javascript:alert(1))');
    expect(js).not.toMatch(/href="javascript:/i);
  });

  it('builds the href from the target, never from the label', () => {
    const a = new DOMParser()
      .parseFromString(render(`[[${URN}|/evil|https://evil.example]]`), 'text/html')
      .querySelector('a');
    // A label containing | is still a label; the href stays the resolver route.
    expect(a).not.toBeNull();
    expect(a!.getAttribute('href')).toBe(`/app/u/${URN}`);
    expect(a!.textContent).toBe('/evil|https://evil.example');
  });

  it('keeps ordinary markdown and leaves code spans verbatim', () => {
    const html = render(`**bold** \`[[${URN}|x]]\``);
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain(`<code>[[${URN}|x]]</code>`);
  });

  it('keeps a traversal target under /app/u/ as one encoded segment (#1512)', () => {
    const target = 'ama:node:a:b:../../../settings/tokens';
    const a = new DOMParser().parseFromString(render(`[[${target}|x]]`), 'text/html').querySelector('a')!;
    const href = a.getAttribute('href')!;
    const u = new URL(href, 'http://portal.test/app/team-chat');
    expect(u.pathname.startsWith('/app/u/')).toBe(true);
    expect(u.pathname.slice('/app/u/'.length)).not.toContain('/');
    expect(decodeURIComponent(href.slice('/app/u/'.length))).toBe(target);
  });

  it('an HTML entity in a target cannot decode into a path separator (#1512 §10)', () => {
    // `&sol;` / `&bsol;` are not touched by the segment encoder; only escaping
    // `&` in the attribute keeps them literal instead of `/` and `\\`.
    const target = 'ama:node:a:b:..&sol;..&sol;..&bsol;settings&sol;tokens';
    const a = new DOMParser().parseFromString(render(`[[${target}|x]]`), 'text/html').querySelector('a')!;
    const u = new URL(a.getAttribute('href')!, 'http://portal.test/app/team-chat');
    expect(u.pathname.startsWith('/app/u/')).toBe(true);
    expect(u.pathname.slice('/app/u/'.length)).not.toContain('/');
    expect(decodeURIComponent(u.pathname.slice('/app/u/'.length))).toBe(target);
  });
});

describe('renderChatMarkdown breaks option (#3572)', () => {
  it('is off by default and when false: a single newline stays inside one paragraph', () => {
    expect(renderChatMarkdown('a\nb')).not.toContain('<br');
    expect(renderChatMarkdown('a\nb', { breaks: false })).not.toContain('<br');
    expect(renderChatMarkdown('a\nb', {})).toBe(renderChatMarkdown('a\nb'));
  });
  it('turns a single newline into a line break only when asked', () => {
    expect(renderChatMarkdown('a\nb', { breaks: true })).toContain('<br');
  });
});

describe('chat-style surfaces follow the images switch (#3727)', () => {
  const REMOTE = 'https://tracker.example/b.png?u=1';
  const BODY = `before ![md](${REMOTE}) middle <img src="${REMOTE}?raw" alt="raw"> after`;
  const box = (html: string) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    return d;
  };
  /** What a memory-backed surface does: the same answer to both halves. */
  const renderChatHtml = (src: string, o: { images?: boolean } = {}) => sanitizeChatHtml(renderChatMarkdown(src, o), o);
  /** Everything in the markup that would make the browser request an address. */
  const requests = (d: HTMLElement) => [...d.querySelectorAll('img, [src], [srcset]')].map((e) => e.outerHTML);

  it('says nothing, shows text: a Markdown image and an HTML image are both the text written, with no <img> and no source', () => {
    const d = box(sanitizeChatHtml(renderChatMarkdown(BODY)));
    expect(requests(d)).toEqual([]);
    expect(d.textContent).toContain(`![md](${REMOTE})`);
    expect(d.textContent).toContain(`<img src="${REMOTE}?raw"`);
    expect(d.textContent).toContain('before');
    expect(d.textContent).toContain('after');
  });

  it('both halves given the same answer: nothing said, or false, is the same closed state', () => {
    expect(requests(box(renderChatHtml(BODY)))).toEqual([]);
    expect(requests(box(renderChatHtml(BODY, { images: false })))).toEqual([]);
  });

  it('only images: true shows both kinds as images', () => {
    const d = box(renderChatHtml(BODY, { images: true }));
    expect(d.querySelectorAll('img')).toHaveLength(2);
    expect([...d.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([REMOTE, `${REMOTE}?raw`]);
  });

  it('a value that is not exactly true is closed', () => {
    for (const loose of ['true', 1, {}, 'on']) {
      expect(requests(box(renderChatHtml(BODY, { images: loose as never }))), String(loose)).toEqual([]);
    }
  });

  it('one half alone cannot open it: the HTML half closed keeps even a Markdown image as text', () => {
    const open = renderChatMarkdown(BODY, { images: true });
    expect(requests(box(sanitizeChatHtml(open)))).toEqual([]);
  });

  it('a platform-stored image counts as remote: a path on this site is text too', () => {
    const d = box(renderChatHtml('![x](/api/assets/abc/content) <img src="/api/assets/abc/content">'));
    expect(requests(d)).toEqual([]);
  });

  it('links, formatting and the rest of the message are untouched', () => {
    const d = box(renderChatHtml('**bold** and [a link](https://example.com) and ![i](https://t.example/i.png)'));
    expect(d.querySelector('strong')?.textContent).toBe('bold');
    expect(d.querySelector('a[href="https://example.com"]')).not.toBeNull();
  });

  it('showHidden keeps an image as text even when images is on: nothing a worker could read is hidden from a reader', () => {
    const d = box(sanitizeChatHtml(renderChatMarkdown(`![x](${REMOTE})`, { showHidden: true, images: true })));
    expect(requests(d)).toEqual([]);
    expect(d.textContent).toContain(`![x](${REMOTE})`);
  });
});
