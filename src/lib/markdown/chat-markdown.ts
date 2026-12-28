/**
 * Markdown for the surfaces that have no containing memory — team chat, node
 * comments, agent/worker chats, the worker briefing (#1493).
 *
 * They render `[[hrn:node:…|label]]` (and `[label](hrn:node:…)`) as a link to the
 * node, through the same renderer the node page uses, so the rule is not copied.
 * Spec: hrn:node:hadronmemory.com:specs:cor:urn:020:01.
 *
 * Two deliberate differences from the node page:
 *  - Only a fully qualified target is claimed. A bare `[[loc]]` has no memory to
 *    resolve against here and stays as written.
 *  - There is no lookup, so every link is the "unchecked" form: the `/app/u/<urn>`
 *    resolver route, which applies access control on click. The link text is the
 *    authored label, else the URN. Nothing is checked, so no node name or
 *    existence is revealed, and a broken-link marker is never shown.
 *
 * The result is NOT sanitized — callers pass it to DOMPurify before `{@html}`
 * (Portal Invariant P4, hrn:node:hadronmemory.com:hadron-portal:review:sanitize-html-with-dompurify).
 */

import { Marked } from 'marked';
import { t } from '$lib/i18n/t';
import { composeNodeUrn } from '$lib/urn/compose-node-urn';
import { encodeUrnPathSegment } from '$lib/urn/encode-urn-segment';
import { exposeUnreferencedDefinitions } from './expose-hidden-markdown';
import { createNodeMarkdownRenderer } from './node-renderer';
import { extractWikilinks, type WikilinkMap } from './wikilink';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeText = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/**
 * `breaks`: a single newline is a line break (free text typed as plain lines, e.g. a task description).
 * `showHidden`: nothing the author typed is dropped (portal#3712). Raw HTML, an HTML comment and an image come out as
 * the text that was written, escaped and never stripped, and so does a link definition no link refers to. Without it
 * a reader can miss text a worker reading the same source sees.
 * `images` (portal#3727): a Markdown image is an `<img>` ONLY for exactly `images: true`; otherwise it is the text written. Whether
 * the text may carry one is the switch of the memory it is kept in (`imagesAllowedBy`); a surface with no memory passes nothing and
 * gets text. This is the Markdown half: an image written as HTML is `sanitizeChatHtml`'s, or use `renderChatHtml` for both.
 */
export function renderChatMarkdown(source: string, opts: { breaks?: boolean; showHidden?: boolean; images?: boolean } = {}): string {
  const links: WikilinkMap = {};
  for (const ref of extractWikilinks(source)) {
    // Only node-prefixed targets are claimed by the renderer; the rest need no entry.
    if (!ref.memoryUrn || !/^(?:ama|hrn|urn):node:/i.test(ref.target)) continue;
    try {
      links[ref.target] = {
        // #1512: one encoded segment, so an authored `../` cannot leave /app/u/.
        href: `/app/u/${encodeUrnPathSegment(composeNodeUrn(ref.memoryUrn, ref.loc))}`,
        label: ref.target,
      };
    } catch {
      // Cannot build a URN to point at: leave the target out of the map and the
      // renderer shows the authored text as an unresolved marker.
    }
  }
  const renderer = createNodeMarkdownRenderer(
    Marked,
    links,
    { unresolvedTitle: t('markdown.wikilink.unresolved', 'Unresolved reference: no node at {target}') },
    // showHidden shows an image as the text written whatever `images` says: nothing a worker could read is hidden from a reader.
    { qualifiedOnly: true, labelMarks: false, images: opts.images === true && opts.showHidden !== true },
  );
  if (opts.showHidden === true) {
    renderer.use({
      renderer: {
        html(token) {
          const written = escapeText(token.raw.replace(/\n+$/, ''));
          return token.block ? `<p>${written.replace(/\n/g, '<br>')}</p>\n` : written;
        },
        // A task-list box is an <input>, which the sanitizer removes: `- [x]` and `- [ ]` would both read as plain items.
        checkbox: (token) => (token.checked ? '[x] ' : '[ ] '),
      },
    });
    exposeUnreferencedDefinitions(renderer, source);
  }
  return renderer.parse(source, { async: false, ...(opts.breaks === true ? { breaks: true } : {}) }) as string;
}
