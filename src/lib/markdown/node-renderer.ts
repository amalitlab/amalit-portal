import DOMPurify from 'dompurify';
import type { Marked } from 'marked';
import { wikilinkExtension, WIKILINK_UNRESOLVED_CLASS, type WikilinkMap, type WikilinkStrings } from './wikilink';

// Authored styles can decorate node content, but layout/positioning properties
// must not let a node cover or impersonate the portal chrome.
const SAFE_INLINE_STYLES = new Set([
  'background-color',
  'border-color',
  'border-radius',
  'border-style',
  'border-width',
  'color',
  'font-style',
  'font-weight',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'text-align',
  'text-decoration',
]);

// Markdown formatting plus inert HTML content. Interactive controls and form
// actions must never be supplied by a writable node in the portal's origin.
export const NOTE_TAGS = [
  'a', 'abbr', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'cite',
  'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'input', 'ins', 'kbd', 'li',
  'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strong',
  'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr',
  'u', 'ul', 'var',
];
export const NOTE_ATTRIBUTES = [
  'alt', 'checked', 'class', 'colspan', 'disabled', 'height', 'href',
  'open', 'rowspan', 'src', 'start', 'style', 'title', 'type', 'width',
];

function safeInlineStyle(raw: string, document: Document): string {
  const parsed = document.createElement('span').style;
  parsed.cssText = raw;
  const safe = document.createElement('span').style;
  for (let i = 0; i < parsed.length; i++) {
    const property = parsed.item(i);
    const value = parsed.getPropertyValue(property);
    if (
      SAFE_INLINE_STYLES.has(property) &&
      !parsed.getPropertyPriority(property) &&
      !/(?:url|var|expression)\s*\(/i.test(value)
    ) {
      safe.setProperty(property, value);
    }
  }
  return safe.cssText;
}

function safeClassNames(raw: string): string {
  return raw.split(/\s+/).filter(Boolean).map((name) => {
    // Keep classes emitted by our Markdown extensions. Namespace authored
    // classes so they cannot activate the portal's Tailwind utility rules.
    if (name === 'wikilink' || name === WIKILINK_UNRESOLVED_CLASS || /^language-[\w-]+$/.test(name)) {
      return name;
    }
    return /^[\w-]+$/.test(name) ? `node-html-${name}` : '';
  }).filter(Boolean).join(' ');
}

let nodePurifier: ReturnType<typeof DOMPurify> | null = null;

/**
 * The style/class/input rules every portal Markdown path shares. One installer,
 * so the dedicated spec-document sanitizer (#1720) cannot drift from the node
 * path on what an authored style, class or input may do.
 */
export function installSharedMarkdownHooks(instance: ReturnType<typeof DOMPurify>): void {
  instance.addHook('uponSanitizeAttribute', (node, attribute) => {
    if (attribute.attrName === 'style') {
      attribute.attrValue = safeInlineStyle(attribute.attrValue, node.ownerDocument);
      attribute.keepAttr = Boolean(attribute.attrValue);
    } else if (attribute.attrName === 'class') {
      attribute.attrValue = safeClassNames(attribute.attrValue);
      attribute.keepAttr = Boolean(attribute.attrValue);
    }
  });
  instance.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeName.toLowerCase() !== 'input') return;
    // Marked emits disabled checkboxes for GFM task lists. Treat authored
    // inputs the same way, with no submit-capable input type or name.
    node.setAttribute('type', 'checkbox');
    node.setAttribute('disabled', '');
    node.removeAttribute('src');
  });
}

function purifier(): ReturnType<typeof DOMPurify> {
  if (nodePurifier) return nodePurifier;
  const instance = DOMPurify(window);
  installSharedMarkdownHooks(instance);
  nodePurifier = instance;
  return instance;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeText = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

/**
 * `noImages` (portal#3720): a Markdown image comes out as the text that was written, not an `<img>`. An `<img>` is a request to
 * whatever address the author typed, so on text any worker can write it is a tracking beacon. Pair it with `renderNodeMarkdown`'s
 * own `noImages`, which does the same for an image written as HTML.
 */
export function createNodeMarkdownRenderer(
  MarkedClass: typeof Marked,
  wikilinks: WikilinkMap,
  strings: WikilinkStrings,
  options: { qualifiedOnly?: boolean; labelMarks?: boolean; noImages?: boolean } = {},
): Marked {
  const { noImages, ...extension } = options;
  // #2719: node surfaces render the marks in an authored link label; chat passes `labelMarks: false`.
  const renderer = new MarkedClass({ extensions: [wikilinkExtension(wikilinks, strings, { labelMarks: true, ...extension })] });
  if (noImages === true) renderer.use({ renderer: { image: (token) => escapeText(token.raw) } });
  return renderer;
}

/**
 * Authored HTML reduced to the formatting-only profile: the note tags and attributes, the shared style,
 * class and input rules, no stylesheet element. The one definition of "inert enough to show"; the node
 * page and every chat-style surface (`sanitizeChatHtml`) go through it.
 */
export function sanitizeNoteHtml(html: string): string {
  return purifier().sanitize(html, {
    ALLOWED_TAGS: NOTE_TAGS,
    ALLOWED_ATTR: NOTE_ATTRIBUTES,
    // A stylesheet element can target the whole portal, outside node content.
    FORBID_TAGS: ['style'],
  });
}

/**
 * An `<img>` left in sanitized HTML, as the text of its own tag. Parsed by `DOMParser`, whose document is inert: an image in the
 * page's own document would be requested the moment it was parsed. Nothing is written into the page here, only read back.
 */
function imagesAsText(html: string): string {
  const inert = new DOMParser().parseFromString(html, 'text/html');
  for (const image of inert.body.querySelectorAll('img')) image.replaceWith(inert.createTextNode(image.outerHTML));
  // Only text was added, escaped by the serializer; the second pass makes the one sanitizer the last word all the same.
  return sanitizeNoteHtml(inert.body.innerHTML);
}

export function renderNodeMarkdown(renderer: Marked, source: string, options: { noImages?: boolean } = {}): string {
  // Preserve authored HTML (including inline styles) while sanitizing every
  // output path before the node page inserts it with {@html}.
  const clean = sanitizeNoteHtml(renderer.parse(source, { async: false }) as string);
  return options.noImages === true ? imagesAsText(clean) : clean;
}
