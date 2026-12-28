import { describe, expect, it } from 'vitest';
import { Marked } from 'marked';
import { sanitizeChatHtml, sanitizeEmailHtml } from './authored-html';
import { createNodeMarkdownRenderer, renderNodeMarkdown } from './node-renderer';
import { AUTHORED_EMAIL_HTML, AUTHORED_MARKDOWN, inertProblems } from '$lib/test/authoredHtml';

const dom = (html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d;
};

/** One payload per class of markup that must not act, each on its own so a miss names the class. */
const CLASSES: Array<[string, string]> = [
  ['a form with an action', '<form action="/x" method="post"><span>f</span></form>'],
  ['a text input', '<input type="text" name="n" value="v">'],
  ['a submit input', '<input type="submit" value="Go" formaction="/x">'],
  ['a button', '<button type="submit" formaction="/x">Go</button>'],
  ['a style element', '<style>.a { color: red }</style><p>t</p>'],
  ['a positioning inline style', '<div style="position:fixed;top:0;left:0;z-index:9999">t</div>'],
  ['an inset inline style', '<div style="inset:0;color:red">t</div>'],
  ['a utility class', '<div class="fixed inset-0 z-50">t</div>'],
  ['an id', '<div id="portal-banner">t</div>'],
  ['an inline handler', '<p onclick="alert(1)" onmouseover="alert(1)">t</p>'],
  ['a frame', '<iframe src="/app/account"></iframe><p>t</p>'],
  ['an svg', '<svg><a href="javascript:alert(1)"><text>t</text></a></svg>'],
  ['a script link', '<a href="javascript:alert(1)">t</a>'],
  ['a textarea and a select', '<textarea name="a">x</textarea><select name="s"><option>o</option></select>'],
];

describe.each([
  ['chat markdown', sanitizeChatHtml],
  ['email', sanitizeEmailHtml],
])('%s keeps no markup that can act', (_name, sanitize) => {
  it.each(CLASSES)('drops %s', (_c, html) => {
    const out = dom(sanitize(html));
    expect(inertProblems(out)).toEqual([]);
    expect(out.querySelector('iframe, svg, textarea, select, [onclick], [onmouseover]')).toBeNull();
    expect(out.querySelector('a[href^="javascript"]')).toBeNull();
  });
  it('keeps ordinary formatting', () => {
    const out = dom(sanitize('<p>a <strong>b</strong> <em>c</em> <code>d</code></p><ul><li>x</li></ul><table><tbody><tr><td>y</td></tr></tbody></table><blockquote>q</blockquote><a href="https://example.com/">l</a>'));
    for (const tag of ['strong', 'em', 'code', 'ul', 'li', 'table', 'td', 'blockquote']) expect(out.querySelector(tag), tag).not.toBeNull();
    expect(out.querySelector('a')!.getAttribute('href')).toBe('https://example.com/');
  });
});

/** Styles that move, resize, hide or fetch: each is dropped by both profiles, whatever else the style holds. */
const MOVING_STYLES = [
  'position:fixed', 'position:absolute', 'top:0', 'left:0', 'right:0', 'bottom:0', 'inset:0', 'z-index:9999',
  'transform:translateY(-9999px)', 'translate:0 -9999px', 'margin-left:-9999px', 'margin:-100px', 'width:100vw', 'height:100vh',
  'min-height:100vh', 'float:left', 'display:none', 'visibility:hidden', 'opacity:0', 'overflow:hidden', 'pointer-events:none',
  'background:url(https://tracker.example.invalid/p.png)', 'background-image:url(https://tracker.example.invalid/p.png)',
  'filter:blur(9px)', 'clip-path:circle(0)', "content:'x'", 'color:red !important', 'color:var(--x)',
];
describe('an inline style keeps decoration only', () => {
  it.each(MOVING_STYLES)('chat drops %s and keeps the colour beside it', (decl) => {
    const span = dom(sanitizeChatHtml(`<span style="${decl};color:red">t</span>`)).querySelector('span')!;
    const kept = [...Array(span.style.length).keys()].map((i) => span.style.item(i));
    // The `background` shorthand is expanded by the parser into a harmless transparent colour: what must not survive is the fetch.
    const harmless = (p: string) => p === 'color' || (decl.startsWith('background:') && p === 'background-color' && span.style.backgroundColor === 'transparent');
    expect(kept.every(harmless), `${decl} -> ${span.getAttribute('style')}`).toBe(true);
    expect(span.getAttribute('style') ?? '').not.toMatch(/url|tracker/);
  });
  it('chat keeps each decorating property', () => {
    const span = dom(sanitizeChatHtml('<span style="color:red;background-color:#eee;font-weight:bold;font-style:italic;text-align:center;text-decoration:underline;padding:2px;border-width:1px;border-style:solid;border-color:red;border-radius:2px">t</span>')).querySelector('span')!;
    expect(span.style.length).toBeGreaterThanOrEqual(10);
  });
  it('email keeps no style at all', () => {
    expect(dom(sanitizeEmailHtml('<span style="color:red">t</span>')).querySelector('span')!.hasAttribute('style')).toBe(false);
  });
});

describe('the chat profile', () => {
  it('agrees with the node page render of the same source', () => {
    const marked = createNodeMarkdownRenderer(Marked, {}, { unresolvedTitle: 'u' });
    expect(sanitizeChatHtml(marked.parse(AUTHORED_MARKDOWN, { async: false }) as string)).toBe(renderNodeMarkdown(marked, AUTHORED_MARKDOWN));
  });
  it('keeps what chat renders and is inert: links, code, lists, tables, task checkboxes, images, details', () => {
    const out = dom(sanitizeChatHtml('<input type="checkbox" checked><details><summary>s</summary>d</details><img src="/a.png" alt="a"><pre><code class="language-ts">x</code></pre>', { images: true }));
    expect(out.querySelector('input')!.hasAttribute('disabled')).toBe(true);
    expect(out.querySelector('details summary')).not.toBeNull();
    expect(out.querySelector('img')!.getAttribute('src')).toBe('/a.png');
    expect(out.querySelector('code')!.className).toBe('language-ts');
  });
  it('turns an authored input into a disabled checkbox with no name or source', () => {
    const input = dom(sanitizeChatHtml('<input type="text" name="n" src="/x" value="v">')).querySelector('input')!;
    expect(input.getAttribute('type')).toBe('checkbox');
    expect(input.hasAttribute('disabled')).toBe(true);
    expect(input.hasAttribute('name')).toBe(false);
    expect(input.hasAttribute('src')).toBe(false);
  });
  it('namespaces an authored class so no utility rule applies to it', () => {
    expect(dom(sanitizeChatHtml('<div class="fixed inset-0">t</div>')).querySelector('div')!.className).toBe('node-html-fixed node-html-inset-0');
  });
  it('drops a style that positions and keeps one that only decorates', () => {
    const style = dom(sanitizeChatHtml('<span style="color:red;position:fixed;top:0">t</span>')).querySelector('span')!.getAttribute('style')!;
    expect(style).toContain('color');
    expect(style).not.toMatch(/position|top/);
  });
});

describe('the email profile', () => {
  const out = () => dom(sanitizeEmailHtml(AUTHORED_EMAIL_HTML));
  it('drops every style, class and id and every data and aria attribute', () => {
    const d = dom(sanitizeEmailHtml('<p style="color:red" class="a" id="b" data-x="1" aria-label="l" lang="en" dir="rtl">t</p>'));
    expect(d.querySelector('p')!.getAttributeNames()).toEqual([]);
  });
  it('drops a remote image, whatever its attributes, and keeps an embedded one', () => {
    expect(dom(sanitizeEmailHtml('<img src="https://tracker.example.invalid/p.gif">')).querySelector('img')).toBeNull();
    expect(dom(sanitizeEmailHtml('<img src="//tracker.example.invalid/p.gif">')).querySelector('img')).toBeNull();
    expect(dom(sanitizeEmailHtml('<img src="http://tracker.example.invalid/p.gif" width="1" height="1">')).querySelector('img')).toBeNull();
    expect(dom(sanitizeEmailHtml('<img srcset="https://tracker.example.invalid/p.gif 1x" src="cid:abc">')).querySelector('img')).toBeNull();
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(dom(sanitizeEmailHtml(`<img src="${png}" alt="x">`)).querySelector('img')!.getAttribute('src')).toBe(png);
  });
  it('drops an embedded vector image, which can carry script and links', () => {
    expect(dom(sanitizeEmailHtml('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">')).querySelector('img')).toBeNull();
  });
  it('sets rel on every link and keeps no target', () => {
    const a = out().querySelector('a[href="https://example.com/page"]')!;
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a.hasAttribute('target')).toBe(false);
  });
  it('keeps web, mail and phone links and drops script, data and other schemes', () => {
    const d = dom(sanitizeEmailHtml('<a href="mailto:a@example.invalid">m</a><a href="tel:+100">t</a><a href="data:text/html,x">d</a><a href="vbscript:x">v</a><a href="JaVaScRiPt:x">j</a>'));
    expect([...d.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['mailto:a@example.invalid', 'tel:+100', null, null, null]);
  });
  it('drops a link into the portal itself: an outside sender has no reason to point there', () => {
    expect(dom(sanitizeEmailHtml('<a href="/app/account">a</a><a href="//example.invalid/">b</a>')).querySelectorAll('a[href]').length).toBe(0);
  });
  it('keeps a cell span, which is a number and not a link', () => {
    const td = dom(sanitizeEmailHtml('<table><tbody><tr><td colspan="2" rowspan="3" title="t">x</td></tr></tbody></table>')).querySelector('td')!;
    expect(td.getAttribute('colspan')).toBe('2');
    expect(td.getAttribute('rowspan')).toBe('3');
  });
  it('gives an anchor with no href no rel', () => {
    expect(dom(sanitizeEmailHtml('<a name="x">t</a>')).querySelector('a')!.hasAttribute('rel')).toBe(false);
  });
  it('keeps the message text when it strips the wrapper', () => {
    expect(out().textContent).toContain('Hello');
    expect(out().textContent).toContain('covering text');
  });
});
