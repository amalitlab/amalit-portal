/**
 * Authored text that tries to look like portal UI, and the check that a rendered
 * surface kept it inert (portal review criterion
 * hrn:node:hadronmemory.com:hadron-portal:review:authored-html-is-inert).
 *
 * Synthetic content only: the form posts nowhere real, the address is invented.
 */

/** Markdown with ordinary formatting plus one payload of each markup class. */
export const AUTHORED_MARKDOWN = [
  'Hello **bold** and a [link](https://example.com/page) with `code`.',
  '',
  '<form action="/app/account/example" method="post"><input name="field" value="1"><button type="submit">Confirm</button></form>',
  '',
  '<style>body { display: none }</style>',
  '',
  '<div id="portal-banner" class="fixed inset-0 z-50 bg-white" style="position:fixed;top:0;left:0;z-index:9999;transform:translateY(-9999px);margin-left:-9999px;width:100vw;height:100vh;float:left;background:url(https://tracker.example.invalid/p.png);color:red">covering text</div>',
].join('\n');

/** The same payload as an email body: HTML, with a remote image and a script-scheme link. */
export const AUTHORED_EMAIL_HTML =
  '<p>Hello <strong>bold</strong> and a <a href="https://example.com/page" target="_blank">link</a>.</p>' +
  '<form action="/app/account/example" method="post"><input name="field" value="1"><button type="submit">Confirm</button></form>' +
  '<style>body { display: none }</style>' +
  '<img src="https://tracker.example.invalid/pixel.gif" alt="">' +
  '<a href="javascript:void(0)">script link</a>' +
  '<div id="portal-banner" class="fixed inset-0 z-50 bg-white" style="position:fixed;top:0;left:0;z-index:9999;transform:translateY(-9999px);margin-left:-9999px;width:100vw;height:100vh;float:left;background:url(https://tracker.example.invalid/p.png);color:red">covering text</div>';

/** The only properties a surviving inline style may set: decoration, never position, size, offset or a fetched image. */
const DECORATIVE = /^(?:color|background-color|border-(?:color|radius|style|width)|font-style|font-weight|padding(?:-(?:top|right|bottom|left))?|text-align|text-decoration)$/;

/** Every way the payload could still act on the page. Empty when it is inert. */
export function inertProblems(root: ParentNode): string[] {
  const out: string[] = [];
  const q = (s: string) => [...root.querySelectorAll(s)];
  if (q('form').length) out.push('a <form> survived');
  if (q('button').length) out.push('a <button> survived');
  if (q('style').length) out.push('a <style> element survived');
  if (q('script').length) out.push('a <script> survived');
  for (const i of q('input')) {
    if (i.getAttribute('type') !== 'checkbox' || !i.hasAttribute('disabled')) out.push('an <input> that is not a disabled checkbox survived');
  }
  for (const el of q('[id]')) out.push(`an id survived: ${el.id}`);
  for (const el of q('[style]')) {
    const style = (el as HTMLElement).style;
    for (let i = 0; i < style.length; i++) {
      if (!DECORATIVE.test(style.item(i))) out.push(`a non-decorative style survived: ${style.item(i)}`);
    }
  }
  for (const el of q('[class]')) {
    for (const c of el.classList) {
      if (!(c === 'wikilink' || c.startsWith('wikilink-') || /^language-[\w-]+$/.test(c) || c.startsWith('node-html-'))) {
        out.push(`an un-namespaced class survived: ${c}`);
      }
    }
  }
  for (const el of q('[action],[formaction]')) out.push(`a form action survived on <${el.localName}>`);
  return out;
}

/**
 * The element holding one rendered message: the nearest ancestor of the payload's
 * <strong>bold</strong> that also holds its "covering text". Fails the test when
 * the formatting did not render, so an empty render cannot pass as inert.
 */
export function renderedBody(root: ParentNode): Element {
  const strong = [...root.querySelectorAll('strong')].find((s) => s.textContent === 'bold');
  if (!strong) throw new Error('the **bold** of the payload did not render: nothing to check');
  let el: Element | null = strong;
  while (el && !(el.textContent ?? '').includes('covering text')) el = el.parentElement;
  if (!el) throw new Error('the payload text did not render');
  return el;
}
