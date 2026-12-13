import { inspectSource as inspect } from './amber-guard';

export const fixtureColors = ['#ffd166', '#ffb703', '#fb8500', '#e07600', '#c46700'];
export const fixtureCss = `@theme {\n${fixtureColors.map((color, i) => `--color-amber-${(i + 3) * 100}: ${color};`).join('\n')}\n}`;
export const inspectSource = (file: string, source: string) => inspect(file, source, fixtureColors);
