/**
 * The two ways authored text reaches a page as HTML, both behind one rule: only formatting survives.
 *
 *  - `sanitizeChatHtml`: Markdown from chat, comments, briefings and agent replies. The same
 *    formatting-only profile the node page uses (`sanitizeNoteHtml`), so a surface cannot drift from it.
 *  - `sanitizeEmailHtml`: an email body, whose author can be any outside sender. A stricter profile than
 *    the node one: no `style`, `class` or `id`, no form controls, no image unless it is embedded, links
 *    that open without the opener or a referrer.
 *
 * Both give an empty string where there is no DOM (server render), so a sink is never fed unsanitized text.
 * Portal Invariant P4 (hrn:node:hadronmemory.com:hadron-portal:review:sanitize-html-with-dompurify) and
 * hrn:node:hadronmemory.com:hadron-portal:review:authored-html-is-inert.
 */
import DOMPurify from 'dompurify';
import { sanitizeNoteHtml } from './node-renderer';

/**
 * `images` (portal#3727): an `<img>` survives ONLY for exactly `images: true`; otherwise each one is the text of its own tag. This is the
 * HTML half, so an image written as HTML is covered; the Markdown half belongs to the chat Markdown renderer, and a surface gives both the
 * same answer: `sanitizeChatHtml(<chat markdown>(text, { images }), { images })`. A surface with no containing memory passes nothing, and
 * its images are text. The only second argument this takes is that switch; it is never a sanitize profile.
 */
export function sanitizeChatHtml(html: string, options: { images?: boolean } = {}): string {
  if (typeof window === 'undefined') return '';
  return sanitizeNoteHtml(html, { images: options.images === true });
}

/** Reading-only formatting an email needs. `img` is listed, but the hook below keeps only an embedded one. */
const EMAIL_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'del', 'div', 'dl', 'dt', 'em',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q',
  's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr',
  'u', 'ul',
];
const EMAIL_ATTRIBUTES = ['alt', 'colspan', 'href', 'rowspan', 'src', 'title'];

/** An image that carries its own bytes. A remote one tells the sender when and where the mail was read. */
const EMBEDDED_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

let emailPurifier: ReturnType<typeof DOMPurify> | null = null;

function emailInstance(): ReturnType<typeof DOMPurify> {
  if (emailPurifier) return emailPurifier;
  const instance = DOMPurify(window);
  instance.addHook('afterSanitizeAttributes', (node) => {
    const name = node.nodeName.toLowerCase();
    if (name === 'img') {
      if (!EMBEDDED_IMAGE.test(node.getAttribute('src') ?? '')) node.parentNode?.removeChild(node);
    } else if (name === 'a' && node.hasAttribute('href')) {
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
  emailPurifier = instance;
  return instance;
}

export function sanitizeEmailHtml(html: string): string {
  if (typeof window === 'undefined') return '';
  return emailInstance().sanitize(html, {
    ALLOWED_TAGS: EMAIL_TAGS,
    ALLOWED_ATTR: EMAIL_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    // Links go to the web, a mailbox or a phone; `data:` for an embedded image is let through by the hook above.
    ALLOWED_URI_REGEXP: /^(?:https?|mailto|tel):/i,
    // The regexp above is applied to every attribute that is not known to hold text; a cell span holds a number.
    ADD_URI_SAFE_ATTR: ['colspan', 'rowspan'],
  });
}
