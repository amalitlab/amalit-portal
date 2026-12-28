/**
 * Markdown whose author must be read in full (portal#3712): a question's explanations are written by an agent and
 * read by a person who answers on them, so nothing the author typed may disappear on the way to the page.
 *
 * Markdown hides text in three ways. HTML (a comment, a tag) and an image are handled by the overrides in
 * the chat renderer's `showHidden` option; a link definition nothing refers to renders as nothing, and marked gives the
 * renderer no token for it, so it is neutralised here, in the source, before the parse.
 */

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const DEFINITION = /^( {0,3})\[([^\]\n]+)\]:[ \t]*\S/;

const normalise = (label: string): string => label.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * A link definition no reference uses is shown as the text written (`[x]: https://… "text"`); one that something
 * refers to (`[text][x]`, `[x][]`, `[x]`) stays a definition, so the link it makes still works. Definitions inside
 * a fenced code block are already literal text and are left alone.
 */
export function exposeUnusedDefinitions(source: string): string {
  const lines = source.split('\n');
  const definitions: { index: number; label: string }[] = [];
  let fence: string | null = null;
  const prose: string[] = [];
  lines.forEach((line, index) => {
    const opener = FENCE.exec(line);
    if (fence) {
      if (opener && opener[1][0] === fence[0] && opener[1].length >= fence.length && line.trim() === opener[1]) fence = null;
      return;
    }
    if (opener) {
      fence = opener[1];
      return;
    }
    const definition = DEFINITION.exec(line);
    if (definition) definitions.push({ index, label: normalise(definition[2]) });
    else prose.push(line);
  });
  if (definitions.length === 0) return source;
  const text = normalise(prose.join('\n'));
  for (const { index, label } of definitions) {
    if (text.includes(`[${label}]`)) continue;
    lines[index] = lines[index].replace('[', '\\[');
  }
  return lines.join('\n');
}
