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
  for (const match of code.matchAll(/@theme\s*\{/gi)) {
    const start = match.index + match[0].length;
    const end = code.indexOf('}', start);
    if (end < 0 || code.slice(start, end).includes('{')) throw new Error('Malformed or unsupported @theme block');
    themes.push(code.slice(start, end));
  }
  if (!themes.length) throw new Error('Missing @theme block');
  return [300, 400, 500, 600, 700].map((stop) => {
    const matches = themes.flatMap((theme) => [...theme.matchAll(new RegExp(`(?:^|;)\\s*--color-amber-${stop}\\s*:\\s*([^;{}]+);`, 'gi'))]);
    if (matches.length !== 1 || !/^#[\da-f]{6}$/i.test(matches[0][1].trim())) throw new Error(`Missing or malformed amber-${stop} override`);
    return matches[0][1].trim().toLowerCase();
  });
}
