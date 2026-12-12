/** Parse the five overridden light amber hex stops, failing closed on drift. */
export function parseAmberPalette(css: string): string[] {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [300, 400, 500, 600, 700].map((stop) => {
    const matches = [...uncommented.matchAll(new RegExp(`--color-amber-${stop}\\s*:\\s*([^;]+);`, 'gi'))];
    if (matches.length !== 1 || !/^#[\da-f]{6}$/i.test(matches[0][1].trim())) throw new Error(`Missing or malformed amber-${stop} override`);
    return matches[0][1].trim().toLowerCase();
  });
}
