import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commandBarThemePairs } from './command-bar-theme-pairs.mjs';

const component = (script: string, markup = '') =>
	`<script lang="ts">\n  let { dark = true }: { dark?: boolean } = $props();\n${script}\n</script>\n${markup}`;
const pairs = (script: string, markup?: string) =>
	commandBarThemePairs(component(script, markup)).map((p) => [p.dark, p.light]);

describe('commandBarThemePairs (#3229)', () => {
	it('reads the real command bar, error row included', () => {
		const found = commandBarThemePairs(readFileSync('src/lib/components/CommandBar.svelte', 'utf8'));
		expect(found.filter((p) => p.dark.includes('text-red-') && p.light.includes('bg-red-'))).toHaveLength(1);
		expect(found.filter((p) => p.dark.includes('placeholder-'))).toHaveLength(1);
	});

	it.each([
		["<p class={dark?'a':'b'}></p>"],
		["<p class=\"{dark\n  ? 'a'\n  : 'b'}\"></p>"],
		['<p class={dark ? "a" : "b"}></p>'],
		["<p class={dark /* why */ ? 'a' : 'b'}></p>"]
	])('reads a ternary however it is written: %s', (markup) => {
		expect(pairs('', markup)).toEqual([['a', 'b']]);
	});

	it('reads a tone in either key order, and the pick from a tone table', () => {
		const script = `const TINT = { blue: { light: 'b', dark: 'a' } };
  const cls = (tint: 'blue') => { const c = TINT[tint]; return dark ? c.dark : c.light; };`;
		expect(pairs(script)).toEqual([['a', 'b']]);
	});

	it('ignores a property named dark on something else', () => {
		expect(pairs('const o: { dark?: { value: 1 } } = {};\n  const v = o.dark?.value ?? o.dark;')).toEqual([]);
	});

	it.each([
		['a computed arm', '', "<p class={dark ? 'a' : 'b ' + extra}></p>"],
		['a template literal arm', '', "<p class={dark ? `a ${extra}` : 'b'}></p>"],
		['a computed tone', "const t = { dark: 'a ' + extra, light: 'b' };", ''],
		['a tone with no light side', "const t = { dark: 'a' };", ''],
		['a pick from an untracked object', 'const u = Object.fromEntries([]);', '<p class={dark ? u.dark : u.light}></p>'],
		['a pick from a table that is not all tones', 'const T = { x: make() };\n  const c = T.x;', '<p class={dark ? c.dark : c.light}></p>'],
		['a pick shadowed by an each item', "const T = { x: { dark: 'a', light: 'b' } };\n  const c = T.x;", '{#each list as c}<p class={dark ? c.dark : c.light}></p>{/each}'],
		['a pick shadowed by a destructured parameter', "const T = { x: { dark: 'a', light: 'b' } };\n  const c = T.x;\n  const f = ({ c }) => (dark ? c.dark : c.light);", ''],
		['a pick from a reassignable binding', "const T = { x: { dark: 'a', light: 'b' } };\n  const f = () => { let c = T.x; return dark ? c.dark : c.light; };", ''],
		['a negated test', '', "<p class={!dark ? 'a' : 'b'}></p>"],
		['a logical and', '', "<p class={dark && 'a'}></p>"],
		['a class directive', '', '<p class:x={dark}></p>']
	])('refuses %s', (_, script, markup) => {
		expect(() => pairs(script, markup)).toThrow(/CommandBar\.svelte:\d+: .*is not measured/);
	});
});
