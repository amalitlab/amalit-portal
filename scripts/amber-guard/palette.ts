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
  const themes: string[] = [];
  for (const match of code.matchAll(/@theme\b([^{}]*)\{/gi)) {
    const start = match.index + match[0].length;
    const end = code.indexOf('}', start);
    if (end < 0 || code.slice(start, end).includes('{')) throw new Error('Malformed or unsupported @theme block');
    const body = code.slice(start, end);
    if (match[1].trim()) {
      if (/(?:^|;)\s*--color-amber-(?:300|400|500|600|700)\s*:/i.test(body)) throw new Error('Amber override in modified @theme block is unsupported');
    } else themes.push(body);
  }
  if (!themes.length) throw new Error('Missing @theme block');
  return [300, 400, 500, 600, 700].map((stop) => {
    const values = themes.flatMap((theme) => theme.split(';').map((declaration) => declaration.match(new RegExp(`^\\s*--color-amber-${stop}\\s*:\\s*([^{}]+?)\\s*$`, 'i'))?.[1]).filter((value): value is string => value !== undefined));
    if (values.length !== 1) throw new Error(`Missing or duplicated amber-${stop} override (found ${values.length})`);
    if (!/^#[\da-f]{6}$/i.test(values[0].trim())) throw new Error(`Malformed amber-${stop} override`);
    return values[0].trim().toLowerCase();
  });
}
