// Every colour pair CommandBar.svelte picks by its `dark` prop, for test-low-contrast-layout.mjs (#3229). It reads the
// parsed component, so layout and quoting don't matter, and any other use of `dark` throws rather than going unmeasured.
import { parse } from 'svelte/compiler';

const types = new Set(['typeAnnotation', 'typeArguments', 'typeParameters', 'returnType']);
const named = (node, name) => node?.type === 'Identifier' && node.name === name;
const text = (node) => (node?.type === 'Literal' && typeof node.value === 'string' ? node.value : null);
const property = (object, name) =>
  object.properties.find((p) => p.type === 'Property' && !p.computed && named(p.key, name))?.value;

/**
 * @param {string} source
 * @returns {{ index: number, dark: string, light: string }[]}
 */
export function commandBarThemePairs(source) {
  const pairs = [];
  const fail = (node, what) => {
    throw new Error(`CommandBar.svelte:${source.slice(0, node.start).split('\n').length}: ${what} is not measured`);
  };
  const tones = (node) =>
    node?.type === 'ObjectExpression' &&
    node.properties.every((p) => p.value?.type === 'ObjectExpression' && property(p.value, 'dark') && property(p.value, 'light'));
  const constants = (node) =>
    new Map(
      (node.body ?? [])
        .map((statement) => statement.declaration ?? statement)
        .filter((d) => d.type === 'VariableDeclaration' && d.kind === 'const')
        .flatMap((d) => d.declarations.map((v) => [v.id.name, v.init])),
    );
  const { instance, module, fragment } = parse(source, { modern: true });
  const top = new Map([module, instance].flatMap((script) => (script ? [...constants(script.content)] : [])));
  // `dark ? c.dark : c.light` picks a tone measured where it is written, so `c` must be a `const` of the same block,
  // taken from a top-level table of those. Anything less direct is refused.
  const picksTone = (node, block) => {
    const { consequent: a, alternate: b } = node;
    const side = (m, name) => m.type === 'MemberExpression' && !m.computed && named(m.property, name);
    if (!side(a, 'dark') || !side(b, 'light') || a.object.name !== b.object.name) return false;
    const from = block?.get(a.object.name);
    return from?.type === 'MemberExpression' && !block.has(from.object.name) && tones(top.get(from.object.name));
  };

  // `block` holds the constants of the block being read; a function or the markup starts without one.
  const walk = (node, block) => {
    if (Array.isArray(node)) return node.forEach((child) => walk(child, block));
    if (!node || typeof node !== 'object') return;
    if (node.params) block = null;
    if (node.type === 'BlockStatement') block = constants(node);
    if (node.type === 'ConditionalExpression' && named(node.test, 'dark')) {
      const [dark, light] = [text(node.consequent), text(node.alternate)];
      if (dark !== null && light !== null) pairs.push({ index: node.start, dark, light });
      else if (!picksTone(node, block)) fail(node, 'this `dark` ternary');
      return;
    }
    if (node.type === 'ObjectExpression' && property(node, 'dark')) {
      const [dark, light] = [text(property(node, 'dark')), text(property(node, 'light'))];
      if (dark === null || light === null) fail(node, 'this `dark` tone');
      pairs.push({ index: node.start, dark, light });
    }
    if (named(node, 'dark')) fail(node, 'this use of `dark`');
    for (const [key, child] of Object.entries(node)) {
      if (types.has(key)) continue;
      // A name that only labels something is not a read of the prop; `$props()` is where the prop is declared.
      if (key === 'property' && node.type === 'MemberExpression' && !node.computed) continue;
      if (key === 'key' && node.type === 'Property' && !node.computed) continue;
      if (key === 'id' && node.type === 'VariableDeclarator' && node.init?.callee?.name === '$props') continue;
      walk(child, block);
    }
  };

  walk([module?.content, instance?.content, fragment], null);
  return pairs;
}
