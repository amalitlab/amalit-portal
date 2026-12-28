/**
 * Markdown whose author must be read in full (portal#3712): a question's explanations are written by an agent and
 * read by a person who answers on them, so nothing the author typed may disappear on the way to the page.
 *
 * Markdown hides text in three ways. HTML (a comment, a tag) and an image are handled by the overrides in the chat
 * renderer's `showHidden` option. A link definition (`[x]: https://… "title"`) renders as nothing, so one that no
 * link uses is shown here as the text written.
 *
 * "Used" is decided from the lexer's own tokens, not from the text: a `[x]` in a code span or a plain `[x]` the
 * definition does not turn into a link is not a use, and a definition in a quote, in a list item or with its address
 * on the next line is found as well as one that starts a line.
 */
import type { Marked, Token, Tokens } from 'marked';

// What marked itself keys a definition by (its `def` tokenizer): lower case, runs of whitespace as one space.
const keyOf = (label: string): string => label.toLowerCase().replace(/\s+/g, ' ');

/** The definitions a link (not an image: it is shown as text) refers to, as `[text][label]`, `[label][]` or `[label]`. */
function labelsLinkedTo(renderer: Marked, source: string): Set<string> {
  const used = new Set<string>();
  // An image is shown as the text written, so a `[label]` inside its alt text is text too, not a use. The walk meets
  // the image before what is inside it.
  const insideAnImage = new Set<Token>();
  renderer.walkTokens(renderer.lexer(source), (token: Token) => {
    if (token.type === 'image') renderer.walkTokens((token as Tokens.Image).tokens ?? [], (inner: Token) => void insideAnImage.add(inner));
    if (token.type !== 'link' || insideAnImage.has(token)) return;
    const raw = (token as Tokens.Link).raw;
    // An inline link carries its address, an autolink starts with `<` or a bare address: only a reference has none.
    if (!raw.startsWith('[') || /\]\([\s\S]*\)$/.test(raw)) return;
    const full = /\]\[([^\]]*)\]$/.exec(raw);
    const label = full && full[1] !== '' ? full[1] : /^\[([\s\S]*?)\](?:\[\])?$/.exec(raw)?.[1];
    if (label !== undefined) used.add(keyOf(label));
  });
  return used;
}

/**
 * After this, a definition no link refers to is not a definition for `renderer`: its lines are read as the paragraph
 * they are, so the label, the address and the title all show.
 */
export function exposeUnreferencedDefinitions(renderer: Marked, source: string): void {
  const used = labelsLinkedTo(renderer, source);
  // A label can be defined more than once; the first definition is the one a link takes and the rest render as
  // nothing, so only the first of a used label stays a definition.
  const kept = new Set<string>();
  renderer.use({
    tokenizer: {
      def(src: string) {
        const match = this.rules.block.def.exec(src);
        if (!match) return false;
        const label = keyOf(match[1]);
        if (used.has(label) && !kept.has(label)) {
          kept.add(label);
          return false;
        }
        // Shown as written, as a block of its own (the renderer's `html` rule writes a block's source out as text). Left
        // to the paragraph rule it would join the paragraph before it, and a definition on the next line would be
        // folded into that paragraph too and stop working; its `[u]` would also turn into a link to the first address.
        // The tokenizer's declared result is a definition; an html token takes its place for this one definition.
        return { type: 'html', block: true, raw: match[0], text: match[0], pre: false } as unknown as Tokens.Def;
      },
    },
  });
}
