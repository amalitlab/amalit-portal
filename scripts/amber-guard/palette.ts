import postcss from 'postcss';

/**
 * Throws unless `source` is exactly one well-formed `@keyframes` rule, besides
 * comments. Keyframe step selector grammar is not checked.
 */
function assertThemeKeyframes(source: string): void {
  const nodes = postcss.parse(source).nodes.filter((node) => node.type !== 'comment');
  const atRule = nodes.length === 1 && nodes[0].type === 'atrule' ? nodes[0] : undefined;
  // Keyframe names are one CSS identifier or quoted string. Keep this
  // conservative; malformed multi-token names must not make a theme pass.
  const name = atRule?.params.trim() ?? '';
  const escape = String.raw`\\(?:(?:[\da-f]{6}|[\da-f]{1,5}(?![\da-f]))(?:\r\n|[ \t\r\n\f])?|[^\r\n\da-f])`;
  const ident = new RegExp(String.raw`^(?:--|-?(?:[_a-z\u0080-\uffff]|${escape}))(?:[-_a-z\d\u0080-\uffff]|${escape})*$`, 'i');
  const quoted = /^(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|'(?:[^'\\\r\n]|\\[^\r\n])*')$/;
  const validName = (ident.test(name) && !/^(?:none|default|initial|inherit|unset|revert|revert-layer)$/i.test(name)) || quoted.test(name);
  if (atRule?.name.toLowerCase() !== 'keyframes' || !validName || !atRule.nodes ||
      atRule.nodes.some((node) => node.type !== 'comment' && (node.type !== 'rule' || node.nodes.some((child) => child.type !== 'decl' && child.type !== 'comment')))) {
    throw new Error('Malformed or unsupported @keyframes block');
  }
}

/** Parse the five overridden light amber hex stops, failing closed on drift. */
export function parseAmberPalette(css: string): string[] {
  // Mask comments and strings before looking for declarations. Text in either
  // is not a theme override, and unterminated constructs fail closed.
  let code = '';
  for (let i = 0; i < css.length;) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) throw new Error('Unterminated CSS comment');
      code += ' '.repeat(end + 2 - i); i = end + 2;
    } else if (css[i] === '"' || css[i] === "'") {
      const quote = css[i]; let end = i + 1;
      while (end < css.length && css[end] !== quote) end += css[end] === '\\' ? 2 : 1;
      if (end >= css.length) throw new Error('Unterminated CSS string');
      code += ' '.repeat(end + 1 - i); i = end + 1;
    } else { code += css[i]; i++; }
  }
  // Check balance for the whole CSS input, including stray closing braces.
  // The existing masked scan below remains the authority for theme overrides.
  postcss.parse(css);
  const splitDeclarations = (body: string): string[] => {
    const declarations: string[] = [];
    const groups: string[] = [];
    let start = 0;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '\\') { i++; continue; }
      if (body[i] === '(' || body[i] === '[') groups.push(body[i]);
      else if (body[i] === ')' || body[i] === ']') {
        if (groups.pop() !== (body[i] === ')' ? '(' : '[')) throw new Error('Malformed @theme declaration');
      } else if (body[i] === ';' && groups.length === 0) { declarations.push(body.slice(start, i)); start = i + 1; }
    }
    if (groups.length) throw new Error('Malformed @theme declaration');
    declarations.push(body.slice(start));
    return declarations;
  };
  const themes: string[][] = [];
  let coveredUntil = 0;
  for (const match of code.matchAll(/@theme\b([^{}]*)\{/gi)) {
    if (match.index < coveredUntil) continue;
    const start = match.index + match[0].length;
    let cursor = start, segment = start, body = '', ended = false;
    while (cursor < code.length) {
      // Escaped punctuation belongs to an identifier or value, not structure.
      if (code[cursor] === '\\') { cursor += 2; continue; }
      if (code[cursor] === ';') {
        body += code.slice(segment, cursor + 1);
        segment = ++cursor;
        continue;
      }
      if (code[cursor] === '}') {
        body += code.slice(segment, cursor);
        coveredUntil = cursor + 1;
        ended = true;
        break;
      }
      if (code[cursor] !== '{') { cursor++; continue; }
      // Only a complete @keyframes at-rule directly nested in an unmodified
      // theme is supported. Preserve declaration boundaries on both sides.
      const prelude = code.slice(segment, cursor).trim();
      if (match[1].trim() || !/^@keyframes(?:\s|$)/i.test(prelude)) throw new Error('Malformed or unsupported @theme block');
      let depth = 1, end = cursor + 1;
      while (end < code.length && depth > 0) {
        if (code[end] === '\\') { end += 2; continue; }
        if (code[end] === '{') depth++;
        else if (code[end] === '}') depth--;
        end++;
      }
      if (depth !== 0) throw new Error('Malformed or unsupported @theme block');
      assertThemeKeyframes(css.slice(segment, end));
      body += ' '.repeat(end - segment);
      segment = cursor = end;
    }
    if (!ended) throw new Error('Malformed or unsupported @theme block');
    const declarations = splitDeclarations(body);
    if (match[1].trim()) {
      if (declarations.some((declaration) => /^\s*--color-amber-(?:300|400|500|600|700)\s*:/i.test(declaration))) throw new Error('Amber override in modified @theme block is unsupported');
    } else themes.push(declarations);
  }
  if (!themes.length) throw new Error('Missing @theme block');
  return [300, 400, 500, 600, 700].map((stop) => {
    const values = themes.flatMap((theme) => theme.map((declaration) => declaration.match(new RegExp(`^\\s*--color-amber-${stop}\\s*:\\s*([^{}]+?)\\s*$`, 'i'))?.[1]).filter((value): value is string => value !== undefined));
    if (values.length !== 1) throw new Error(`Missing or duplicated amber-${stop} override (found ${values.length})`);
    if (!/^#[\da-f]{6}$/i.test(values[0].trim())) throw new Error(`Malformed amber-${stop} override`);
    return values[0].trim().toLowerCase();
  });
}
