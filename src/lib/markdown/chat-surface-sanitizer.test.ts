/**
 * #1512 and portal#3552-class hardening: every surface that feeds `renderChatMarkdown` output to
 * `{@html}` must pass it through the ONE shared helper, `sanitizeChatHtml`
 * (src/lib/markdown/authored-html.ts), first. `renderChatMarkdown` is NOT sanitized (marked passes raw
 * HTML through), so dropping the helper at a call site is stored markup injection, and no behavioural
 * test noticed (Portal Invariant P4,
 * hrn:node:hadronmemory.com:hadron-portal:review:sanitize-html-with-dompurify, and
 * hrn:node:hadronmemory.com:hadron-portal:review:authored-html-is-inert).
 *
 * The default `DOMPurify.sanitize(...)` profile keeps forms, inputs, buttons, styles, positioning and
 * utility classes, so a surface calling it directly is the defect this guard now refuses: no surface may
 * import `dompurify` at all, and no `.sanitize(...)` call anywhere in src may use the default profile.
 *
 * The surfaces do not converge on one path: each component owns its own `renderMarkdown`. So this parses
 * every file that imports the renderer (the Svelte AST, so comments and whitespace cannot move the
 * verdict, and an aliased import is still followed) and fails unless each use is either a call that is
 * the only argument of the file's own `sanitizeChatHtml(...)`, or a call assigned to a const whose single
 * use is that argument. Anything else (a call inside a larger expression, the function passed around
 * uncalled, a namespace import) must be reviewed by hand, so the guard refuses it rather than guess.
 *
 * It is a best-effort tripwire, not a proof (#3618). The list names in a sanitize config are resolved by NAME, in
 * one file, with no scope analysis, so it errs both ways, and each way is pinned below ("known limits"):
 *  - it fails closed with false positives: a harmless read such as `ALLOWED_TAGS.includes('p')`, or a config handed
 *    over as a variable instead of written in the call, is refused and has to be rewritten or reviewed by hand;
 *  - it can be bypassed: a list reached through an alias (`const A = ALLOWED_TAGS`) or returned from a function
 *    is changed where the name is not seen. Review catches those; do not read a green run as a security proof.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');

/** The seven chat / comment / briefing / agent-chat surfaces of #1493. The email page is guarded separately below. */
const EXPECTED_SURFACES = [
  'lib/components/AgentChat.svelte',
  'lib/components/ChatThread.svelte',
  'lib/components/NodeDiscussion.svelte',
  'lib/components/TeamChatThread.svelte',
  'lib/components/agent-tasks/TaskDescription.svelte',
  'lib/components/agent-tester/PersonaScript.svelte',
  'lib/components/questions/QuestionMarkdown.svelte',
  'routes/app/agents/[id]/test/+page.svelte',
  'routes/app/workers/[id]/+page.svelte',
];

/**
 * Any spelling that can name the renderer module: `$lib/markdown/chat-markdown`,
 * `./chat-markdown`, `../markdown/chat-markdown.js`, a dynamic `import('…')`.
 * Deliberately a loose text match — discovery fails closed, so a false hit is a
 * visible test failure to resolve by hand, never a silent miss.
 */
const RENDERER_PATH = /chat-markdown/;
const RENDERER_NAME = /renderChatMarkdown/;
/** The shared sanitizer module and its exports (chat markdown, and the stricter email profile). */
const HELPER_PATH = /authored-html/;
const SANITIZER = 'sanitizeChatHtml';
const EMAIL_SANITIZER = 'sanitizeEmailHtml';

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkFiles(p, out);
    else if (/\.(svelte|ts|js)$/.test(p) && !/\.test\.ts$/.test(p)) out.push(p);
  }
  return out;
}

type Node = { type: string; [k: string]: unknown };
const isNode = (v: unknown): v is Node =>
  typeof v === 'object' && v !== null && typeof (v as Node).type === 'string';

/** Depth-first over every AST node in the file, script and markup alike. */
function walk(root: unknown, visit: (n: Node, parent: Node | null) => void) {
  const seen = new WeakSet<object>();
  const go = (v: unknown, parent: Node | null) => {
    if (typeof v !== 'object' || v === null || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) return v.forEach((x) => go(x, parent));
    const node = isNode(v) ? v : null;
    if (node) visit(node, parent);
    for (const [k, child] of Object.entries(v)) {
      if (k === 'loc' || k === 'metadata') continue;
      go(child, node ?? parent);
    }
  };
  go(root, null);
}

/** Empty when every use of the renderer in `source` is sanitized. */
export function unsanitizedUses(source: string): string[] {
  const ast = parse(source, { modern: true }) as unknown;
  const problems: string[] = [];
  const rendererNames = new Set<string>();
  let sanitizer: string | null = null;
  let purify: string | null = null;

  walk(ast, (n) => {
    if (n.type !== 'ImportDeclaration') return;
    const from = (n.source as { value: string }).value;
    for (const s of n.specifiers as Node[]) {
      const local = (s.local as { name: string }).name;
      if (from === 'dompurify' && s.type === 'ImportDefaultSpecifier') purify = local;
      if (HELPER_PATH.test(`${from}'`)) {
        if (s.type === 'ImportSpecifier' && (s.imported as { name: string }).name === SANITIZER) sanitizer = local;
        else problems.push(`unsupported import of the sanitizer helper (${s.type} ${local})`);
      }
      if (RENDERER_PATH.test(`${from}'`)) {
        if (s.type === 'ImportSpecifier' && (s.imported as { name: string }).name === 'renderChatMarkdown') {
          rendererNames.add(local);
        } else {
          problems.push(`unsupported import of the chat renderer (${s.type} ${local})`);
        }
      }
    }
  });
  if (rendererNames.size === 0 && problems.length === 0) return ['no renderChatMarkdown import found'];

  // Every `const NAME = <init>` in the file, so a config key's identifier value can be resolved.
  const constInits = new Map<string, Node>();
  // A name bound more than once in the file (a redeclaration, a shadowing local, a parameter, a function of that name)
  // cannot be resolved by name alone: it resolves to nothing, and the config that uses it is refused.
  const bindings = new Map<string, number>();
  // A name used as anything but a config value (a method call or index write on it, an assignment to it, an
  // argument handed to a function) can change the list after its declaration, so what was read at the const is not
  // what the sanitizer sees: it resolves to nothing too (#3610).
  const touched = new Set<string>();
  const touch = (v: Node | undefined) => {
    if (v?.type === 'Identifier') touched.add((v as unknown as { name: string }).name);
  };
  // Every name a pattern binds: a plain name, a default (`a = 1`), a rest (`...a`), an object or array pattern.
  const bind = (pattern: Node | null | undefined): void => {
    if (!pattern) return;
    const p = pattern as unknown as { name?: string; left?: Node; argument?: Node; value?: Node; properties?: Node[]; elements?: Array<Node | null> };
    switch (pattern.type) {
      case 'Identifier':
        bindings.set(p.name!, (bindings.get(p.name!) ?? 0) + 1);
        break;
      case 'AssignmentPattern':
        bind(p.left);
        break;
      case 'RestElement':
        bind(p.argument);
        break;
      case 'ObjectPattern':
        for (const prop of p.properties ?? []) bind(prop.type === 'RestElement' ? prop : (prop as unknown as { value: Node }).value);
        break;
      case 'ArrayPattern':
        for (const el of p.elements ?? []) bind(el);
        break;
    }
  };
  walk(ast, (n, parent) => {
    if (n.type === 'VariableDeclarator') bind(n.id as Node);
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ClassDeclaration' || n.type === 'ClassExpression') bind(n.id as Node);
    if (n.type === 'MemberExpression') touch(n.object as Node);
    if (n.type === 'AssignmentExpression') {
      touch(n.left as Node);
      if ((n.left as Node).type === 'MemberExpression') touch(((n.left as unknown as { object: Node }).object));
    }
    if (n.type === 'UpdateExpression') touch(n.argument as Node);
    if (n.type === 'CallExpression') for (const a of n.arguments as Node[]) touch(a);
    if (n.type === 'CatchClause') bind(n.param as Node);
    // an import binds a name too: an inner const of the same name would otherwise be the only binding the guard saw
    if (n.type === 'ImportSpecifier' || n.type === 'ImportDefaultSpecifier' || n.type === 'ImportNamespaceSpecifier') bind((n as unknown as { local: Node }).local);
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      for (const param of n.params as Node[]) bind(param);
    }
    if (n.type === 'VariableDeclarator' && parent?.type === 'VariableDeclaration' && parent.kind === 'const') {
      const id = n.id as Node;
      if (id.type === 'Identifier' && n.init) constInits.set((id as unknown as { name: string }).name, n.init as Node);
    }
  });
  const resolveConst = (v: Node | undefined): Node | null => {
    if (!v) return null;
    if (v.type !== 'Identifier') return v;
    const name = (v as unknown as { name: string }).name;
    return bindings.get(name) === 1 && !touched.has(name) ? (constInits.get(name) ?? null) : null;
  };
  const stringList = (v: Node | null): string[] | null => {
    if (!v || v.type !== 'ArrayExpression') return null;
    const out: string[] = [];
    for (const el of v.elements as Array<Node | null>) {
      if (!el || el.type !== 'Literal' || typeof (el as { value?: unknown }).value !== 'string') return null;
      out.push((el as unknown as { value: string }).value);
    }
    return out;
  };
  const FORBIDDEN_TAGS = ['script', 'style', 'img', 'svg', 'math', 'form', 'input', 'button', 'select', 'textarea', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'noscript', 'template', 'video', 'audio', 'source', 'picture'];
  const UNSAFE_URI_SAMPLES = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'data:image/svg+xml,x', 'blob:https://x/y', 'javascript:void(0)', 'javascript:', 'vbscript:msgbox(1)', 'file:///etc/passwd', '//evil.example/x', '/\\evil.example/x', ''];
  const SAFE_URI_SAMPLES = ['https://example.com/x', 'http://example.com', 'mailto:a@b.co', '/app/u/x', '#section'];
  const URI_SAFE_NUMERIC_ATTRS = ['colspan', 'rowspan'];
  const FORBIDDEN_ATTRS = ['style', 'class', 'id', 'name', 'src', 'srcset', 'action', 'formaction', 'form', 'target', 'data'];
  // A sanitize config may only NARROW the default (#3572): each key's value is resolved to a const in this
  // file and checked, so a permissive allowlist is refused, not just a config with the wrong keys.
  const isNarrowingConfig = (cfg: Node | undefined): boolean => {
    if (!cfg || cfg.type !== 'ObjectExpression') return false;
    const entries = new Map<string, Node>();
    for (const p of cfg.properties as Node[]) {
      if (p.type !== 'Property' || p.computed) return false; // a spread or computed key can carry anything
      const key = (p.key as { name?: string; value?: string }).name ?? (p.key as { value?: string }).value;
      if (key === undefined) return false;
      entries.set(key, p.value as Node);
    }
    if (![...entries.keys()].every((k) => ['ALLOWED_TAGS', 'ALLOWED_ATTR', 'ALLOWED_URI_REGEXP', 'ADD_URI_SAFE_ATTR', 'RETURN_DOM_FRAGMENT'].includes(k))) return false;
    const tags = stringList(resolveConst(entries.get('ALLOWED_TAGS')));
    const attrs = stringList(resolveConst(entries.get('ALLOWED_ATTR')));
    if (!tags || !attrs) return false;
    if (tags.some((t) => FORBIDDEN_TAGS.includes(t.toLowerCase()))) return false;
    if (attrs.some((a) => FORBIDDEN_ATTRS.includes(a.toLowerCase()) || /^on/i.test(a))) return false;
    // Attributes exempted from the URI check may only be numeric span counts that are also allowed: never one that can hold a URL.
    if (entries.has('ADD_URI_SAFE_ATTR')) {
      const safe = stringList(resolveConst(entries.get('ADD_URI_SAFE_ATTR')));
      if (!safe || safe.some((a) => !URI_SAFE_NUMERIC_ATTRS.includes(a.toLowerCase()) || !attrs.includes(a))) return false;
    }
    if (entries.has('ALLOWED_URI_REGEXP')) {
      const re = resolveConst(entries.get('ALLOWED_URI_REGEXP')) as { type: string; regex?: { pattern: string; flags?: string } } | null;
      // anchored at the start, and no unescaped wildcard
      if (!re || re.type !== 'Literal' || !re.regex || !re.regex.pattern.startsWith('^')) return false;
      if (re.regex.pattern.replace(/\\./g, '').includes('.')) return false;
      // and by what it does, not by its shape: no script-bearing scheme passes, and the schemes a description is
      // for (web, mail, a portal path, a fragment) still do
      let compiled: RegExp;
      try {
        compiled = new RegExp(re.regex.pattern, re.regex.flags); // both loops stop at the first hit, so a g or y flag's lastIndex never matters
      } catch {
        return false;
      }
      if (UNSAFE_URI_SAMPLES.some((u) => compiled.test(u))) return false;
      // a pattern may be narrower than the default (https only), but it must allow some scheme: the empty set is refused
      if (!SAFE_URI_SAMPLES.some((u) => compiled.test(u))) return false;
    }
    return true;
  };
  /** `{ images }`, `{ images: x }` or `{ 'images': x }`: one plain key, no spread, no computed key, nothing else. */
  const isImagesSwitch = (cfg: Node | undefined): boolean => {
    if (!cfg || cfg.type !== 'ObjectExpression') return false;
    const props = cfg.properties as Node[];
    if (props.length !== 1) return false;
    const p = props[0];
    if (p.type !== 'Property' || p.computed) return false;
    const key = (p.key as { name?: string; value?: string }).name ?? (p.key as { value?: string }).value;
    return key === 'images';
  };
  const isSanitizeCallWith = (parent: Node | null, arg: Node): boolean => {
    if (!parent || parent.type !== 'CallExpression') return false;
    const callee = parent.callee as Node;
    return (
      (callee.type === 'Identifier' &&
        (callee as unknown as { name: string }).name === sanitizer &&
        // the helper takes no profile. Its one optional second argument is the images switch (portal#3727): an object literal whose single
        // key is `images`, so nothing that could widen what survives can ride in it.
        (parent.arguments as Node[])[0] === arg &&
        ((parent.arguments as Node[]).length === 1 ||
          ((parent.arguments as Node[]).length === 2 && isImagesSwitch((parent.arguments as Node[])[1])))) ||
      // The one other accepted form: a surface with a profile of its own, narrower than the default (#3572).
      (callee.type === 'MemberExpression' &&
        !callee.computed &&
        (callee.object as Node).type === 'Identifier' &&
        purify !== null &&
        (callee.object as { name: string }).name === purify &&
        (callee.property as { name: string }).name === 'sanitize' &&
        (parent.arguments as Node[])[0] === arg &&
        (parent.arguments as Node[]).length === 2 &&
        isNarrowingConfig((parent.arguments as Node[])[1]))
    );
  };

  // Gather every Identifier with its parent, once.
  const refs: { id: Node; parent: Node | null }[] = [];
  walk(ast, (n, parent) => {
    if (n.type === 'Identifier' && !(parent?.type ?? '').startsWith('Import')) refs.push({ id: n, parent });
  });
  const named = (name: string) => refs.filter((r) => (r.id as unknown as { name: string }).name === name);

  const parents = new Map<Node, Node | null>();
  walk(ast, (n, parent) => parents.set(n, parent));

  // The sanitizer is matched by name, so the name must mean the import everywhere in the file: every
  // reference has to be the callee of a call. A parameter, local or `{#each}` binding called the same
  // would otherwise shadow the import with an identity function, and a reassignment would swap it.
  if (sanitizer) {
    for (const { id, parent } of named(sanitizer)) {
      if (!(parent?.type === 'CallExpression' && parent.callee === id)) {
        problems.push(`${sanitizer} is rebound, shadowed, reassigned or passed around (it may only be called)`);
      }
    }
  }
  // A surface that keeps a profile of its own may use the library directly, but the name must mean the import:
  // every reference is `DOMPurify.<method>(...)`, called, never assigned, stored or passed around.
  if (purify) {
    for (const { id, parent } of named(purify)) {
      const call = parent?.type === 'MemberExpression' && parent.object === id && !parent.computed ? (parents.get(parent) ?? null) : null;
      const method = parent?.type === 'MemberExpression' ? (parent.property as { name?: string }).name : undefined;
      if (!(call?.type === 'CallExpression' && call.callee === parent) || !['sanitize', 'addHook', 'removeHook'].includes(method ?? '')) {
        problems.push(`${purify} is rebound, shadowed, reassigned or passed around (only ${purify}.sanitize, .addHook and .removeHook calls)`);
      }
    }
  }
  if (!sanitizer && !purify) problems.push(`neither the shared sanitizer ${SANITIZER} nor a narrowed DOMPurify profile is imported`);

  for (const name of rendererNames) {
    for (const { id, parent } of named(name)) {
      if (!parent || parent.type !== 'CallExpression' || parent.callee !== id) {
        problems.push(`${name} is referenced without being called directly`);
        continue;
      }
      const up = parents.get(parent) ?? null;
      if (isSanitizeCallWith(up, parent)) continue;
      if (up?.type === 'VariableDeclarator' && up.init === parent && (up.id as Node).type === 'Identifier') {
        const holder = (up.id as { name: string }).name;
        const uses = named(holder).filter((r) => r.id !== up.id);
        if (uses.length === 1 && isSanitizeCallWith(uses[0].parent, uses[0].id)) continue;
        problems.push(`${holder} (a ${name} result) is used other than as the sanitizer's argument`);
        continue;
      }
      problems.push(`a ${name}(...) call is not passed straight to the shared sanitizer`);
    }
  }
  return problems;
}

const wrap = (script: string, markup = '') => `<script lang="ts">\n${script}\n</script>\n${markup}`;
const IMPORTS = `import { sanitizeChatHtml } from '$lib/markdown/authored-html';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';`;

/**
 * Problem text when `file` (a src-relative path) may reach the renderer without
 * being one of the audited `.svelte` surfaces; empty when it is fine.
 */
export function unauditedImporter(file: string, text: string): string[] {
  if (file === 'lib/markdown/chat-markdown.ts') return [];
  if (!RENDERER_PATH.test(text) && !RENDERER_NAME.test(text)) return [];
  if (file.endsWith('.svelte') && EXPECTED_SURFACES.includes(file)) return [];
  return [`${file} reaches the chat renderer but is not an audited surface`];
}

/** The name a call's callee ends in, seeing through parentheses and a `(0, X.sanitize)(...)` comma. */
function calleeName(e: ts.Expression): string | null {
  let c: ts.Expression = e;
  for (;;) {
    if (ts.isParenthesizedExpression(c)) c = c.expression;
    else if (ts.isBinaryExpression(c) && c.operatorToken.kind === ts.SyntaxKind.CommaToken) c = c.right;
    else break;
  }
  if (ts.isPropertyAccessExpression(c)) return c.name.text;
  if (ts.isElementAccessExpression(c) && ts.isStringLiteralLike(c.argumentExpression)) return c.argumentExpression.text;
  return null;
}

/**
 * `.sanitize(...)` calls in a TS/JS source that do not name a profile: the second argument must be an object
 * literal that sets `ALLOWED_TAGS` (so neither `(x)`, `(x, {})` nor `(x, undefined)` is a profile).
 */
export function defaultProfileSanitizeCalls(source: string): string[] {
  const sf = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const names = (o: ts.ObjectLiteralExpression) =>
    o.properties.map((p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) ? p.name.text : ''));
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && calleeName(n.expression) === 'sanitize') {
      const profile = n.arguments[1];
      if (!(profile && ts.isObjectLiteralExpression(profile) && names(profile).includes('ALLOWED_TAGS'))) {
        out.push(n.getText(sf).slice(0, 80));
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** The text of a `.svelte` file's script blocks: where `DOMPurify.sanitize(...)` calls live. */
function scriptText(source: string): string {
  return [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
}

/**
 * Every `{@html}` in the markup of a `.svelte` file, as its expression text. The email page needs its own
 * proof: its sink is a call of `sanitizeEmailHtml`, imported from the helper, and nothing else.
 */
export function htmlSinks(source: string): string[] {
  const ast = parse(source, { modern: true }) as unknown;
  const out: string[] = [];
  walk(ast, (n) => {
    if (n.type === 'HtmlTag') {
      const e = n.expression as { start: number; end: number };
      out.push(source.slice(e.start, e.end));
    }
  });
  return out;
}

const BLOCK_HOLDER_TAGS = new Set(['div', 'section', 'article', 'main', 'aside', 'p', 'li', 'td', 'th', 'blockquote', 'pre', 'details', 'figure', 'header', 'footer', 'nav', 'ul', 'ol']);

/** The `{@html}` sinks of a `.svelte` file whose enclosing element is not a block-level box carrying `authored-html` (paint containment). */
export function sinksWithoutContainment(source: string): string[] {
  const ast = parse(source, { modern: true }) as unknown;
  const parents = new Map<Node, Node | null>();
  walk(ast, (n, parent) => parents.set(n, parent));
  const out: string[] = [];
  for (const [n] of parents) {
    if (n.type !== 'HtmlTag') continue;
    let up = parents.get(n) ?? null;
    while (up && up.type !== 'RegularElement') up = parents.get(up) ?? null;
    const cls = up && (up.attributes as Node[]).find((a) => a.type === 'Attribute' && (a as unknown as { name: string }).name === 'class');
    const text = cls ? JSON.stringify((cls as unknown as { value: unknown }).value) : '';
    const e = n.expression as { start: number; end: number };
    const tokens = text.replace(/\\"/g, '"');
    const named = /(^|[\s"'])authored-html([\s"'\\]|$)/.test(tokens);
    // Paint containment has no effect on a non-atomic inline box: the holder must be block-level, by its tag or by a display class.
    const tag = up ? String((up as unknown as { name: string }).name).toLowerCase() : '';
    const blockLevel = BLOCK_HOLDER_TAGS.has(tag) || /(^|[\s"'])(?:block|inline-block|flex|grid|flow-root)([\s"'\\]|$)/.test(tokens);
    if (!named || !blockLevel) out.push(source.slice(e.start, e.end));
  }
  return out;
}

/** Empty when every `{@html}` in the file is a one-argument call of `sanitizeEmailHtml` imported from the helper. */
export function emailPageProblems(source: string): string[] {
  const ast = parse(source, { modern: true }) as unknown;
  const problems: string[] = [];
  let imported = false;
  walk(ast, (n) => {
    if (n.type === 'ImportDeclaration') {
      const from = (n.source as { value: string }).value;
      if (from === 'dompurify') problems.push('imports dompurify: the email page must use the shared helper');
      if (HELPER_PATH.test(`${from}'`)) {
        for (const sp of n.specifiers as Node[]) {
          if (sp.type === 'ImportSpecifier' && (sp.imported as { name: string }).name === EMAIL_SANITIZER) {
            imported = (sp.local as { name: string }).name === EMAIL_SANITIZER;
          }
        }
      }
    }
  });
  if (!imported) problems.push(`${EMAIL_SANITIZER} is not imported from the shared helper`);
  const sinks = htmlSinks(source);
  if (sinks.length === 0) problems.push('no {@html} sink found: the guard is not looking at the page');
  for (const e of sinks) {
    if (!new RegExp(`^${EMAIL_SANITIZER}\\([^,()]+\\)$`).test(e.trim())) problems.push(`{@html ${e}} is not a direct ${EMAIL_SANITIZER} call`);
  }
  // The name must mean the import: a local binding of the same name would swap it.
  walk(ast, (n, parent) => {
    if (n.type === 'Identifier' && (n as unknown as { name: string }).name === EMAIL_SANITIZER && parent) {
      const ok = (parent.type === 'CallExpression' && parent.callee === n) || parent.type.startsWith('Import');
      if (!ok) problems.push(`${EMAIL_SANITIZER} is rebound, shadowed or passed around`);
    }
  });
  return problems;
}

const EMAIL_PAGE = 'routes/app/orgs/[id]/exchange/[connectionId]/+page.svelte';

/**
 * Where a `{@html}` sink lives: every one in src, audited by file and count. A new sink fails this test until it is
 * added on purpose. `feeder` records what the audit found feeding it; it is documentation, not asserted (the eight
 * helper sites are proved by the guards above, the renderer sites by their own renderer tests).
 */
const HTML_SINKS: Record<string, { count: number; feeder: string }> = {
  'lib/components/AgentChat.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  'lib/components/ChatThread.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  'lib/components/NodeDiscussion.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  'lib/components/TeamChatThread.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  'lib/components/agent-tester/PersonaScript.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  // Markdown-only profile of its own (portal#3572): no styles, classes, ids, images or forms.
  'lib/components/agent-tasks/TaskDescription.svelte': { count: 1, feeder: 'DOMPurify.sanitize(renderChatMarkdown(...), narrowing config)' },
  // Same narrow profile, and the renderer shows raw HTML, comments, images and unused definitions as text (portal#3712).
  'lib/components/questions/QuestionMarkdown.svelte': { count: 1, feeder: 'DOMPurify.sanitize(renderChatMarkdown(..., showHidden), narrowing config)' },
  'routes/app/agents/[id]/test/+page.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  'routes/app/workers/[id]/+page.svelte': { count: 1, feeder: 'sanitizeChatHtml(renderChatMarkdown(...))' },
  [EMAIL_PAGE]: { count: 1, feeder: 'sanitizeEmailHtml(...)' },
  // The node renderer's inert profile (renderNodeMarkdown): unchanged by this work.
  'routes/app/agents/[id]/definitions/[...loc]/+page.svelte': { count: 1, feeder: 'renderNodeMarkdown' },
  'routes/app/memories/[id]/nodes/[nodeId]/+page.svelte': { count: 3, feeder: 'renderNodeMarkdown' },
  // The spec document renderer's inert profile (renderSpecDocument).
  'lib/components/spec-document/SpecDocumentView.svelte': { count: 1, feeder: 'renderSpecDocument' },
};

describe('chat surfaces sanitize renderChatMarkdown through one helper', () => {
  const all = walkFiles(SRC).map((f) => ({
    file: relative(SRC, f).split('\\').join('/'),
    text: readFileSync(f, 'utf8'),
  }));

  it('covers exactly the known surfaces (a new one must be added here on purpose)', () => {
    const svelte = all.filter((f) => f.file.endsWith('.svelte') && (RENDERER_PATH.test(f.text) || RENDERER_NAME.test(f.text)));
    expect(svelte.map((f) => f.file).sort()).toEqual([...EXPECTED_SURFACES].sort());
  });

  it('no other module (.ts/.js sibling, helper, dynamic import) reaches the renderer', () => {
    expect(all.flatMap((f) => unauditedImporter(f.file, f.text))).toEqual([]);
  });

  describe('discovery (mutants)', () => {
    it.each([
      ['alias import', "import { renderChatMarkdown } from '$lib/markdown/chat-markdown';"],
      ['relative sibling, no extension', "import { renderChatMarkdown } from './chat-markdown';"],
      ['.js spelling', "import { renderChatMarkdown } from '$lib/markdown/chat-markdown.js';"],
      ['parent-relative', "import { renderChatMarkdown } from '../markdown/chat-markdown';"],
      ['dynamic import', "const m = await import('$lib/markdown/chat-markdown');"],
      ['re-export under another name', "export { renderChatMarkdown as md } from './chat-markdown';"],
      ['the name alone, wrapped elsewhere', 'export const md = (t: string) => renderChatMarkdown(t);'],
    ])('rejects an unaudited .ts importer: %s', (_n, text) => {
      expect(unauditedImporter('lib/foo/helper.ts', text).length).toBeGreaterThan(0);
    });
    it('rejects an unlisted .svelte file and allows a listed one', () => {
      const t = "import { renderChatMarkdown } from '$lib/markdown/chat-markdown';";
      expect(unauditedImporter('lib/components/New.svelte', t).length).toBeGreaterThan(0);
      expect(unauditedImporter(EXPECTED_SURFACES[0], t)).toEqual([]);
    });
    it('leaves unrelated files and the module itself alone', () => {
      expect(unauditedImporter('lib/foo/other.ts', "import x from 'y';")).toEqual([]);
      expect(unauditedImporter('lib/markdown/chat-markdown.ts', 'export function renderChatMarkdown() {}')).toEqual([]);
    });
  });

  it.each(EXPECTED_SURFACES)('%s passes every use through sanitizeChatHtml', (file) => {
    expect(unsanitizedUses(readFileSync(join(SRC, file), 'utf8'))).toEqual([]);
  });

  describe('the guard itself (mutants)', () => {
    it('accepts the direct and the assigned-then-sanitized forms', () => {
      expect(unsanitizedUses(wrap(`${IMPORTS}\nconst f = (t) => sanitizeChatHtml(renderChatMarkdown(t));`))).toEqual([]);
      expect(
        unsanitizedUses(wrap(`${IMPORTS}\nfunction f(t){ const raw = renderChatMarkdown(t);\nreturn sanitizeChatHtml(raw); }`)),
      ).toEqual([]);
    });

    it('accepts the one extra argument the helper takes: the images switch, and nothing else in it (portal#3727)', () => {
      for (const ok of [
        'const f = (t, images) => sanitizeChatHtml(renderChatMarkdown(t, { images }), { images });',
        'const f = (t, a) => sanitizeChatHtml(renderChatMarkdown(t, { images: a.on }), { images: a.on });',
        'const f = (t) => sanitizeChatHtml(renderChatMarkdown(t), { images: false });',
        "const f = (t) => sanitizeChatHtml(renderChatMarkdown(t), { 'images': true });",
      ]) {
        expect(unsanitizedUses(wrap(`${IMPORTS}\n${ok}`)), ok).toEqual([]);
      }
    });

    it.each([
      ['the images switch with a sanitize profile beside it', 'const f = (t, images) => sanitizeChatHtml(renderChatMarkdown(t), { images, ADD_TAGS: ["form"] });'],
      ['a profile with the switch spread in', 'const f = (t, o) => sanitizeChatHtml(renderChatMarkdown(t), { ...o, images: true });'],
      ['a spread alone', 'const f = (t, o) => sanitizeChatHtml(renderChatMarkdown(t), { ...o });'],
      ['a computed key', 'const f = (t, k) => sanitizeChatHtml(renderChatMarkdown(t), { [k]: true });'],
      ['an options object by name, which could hold anything', 'const f = (t, o) => sanitizeChatHtml(renderChatMarkdown(t), o);'],
      ['an empty options object', 'const f = (t) => sanitizeChatHtml(renderChatMarkdown(t), {});'],
      ['a different single key', 'const f = (t) => sanitizeChatHtml(renderChatMarkdown(t), { ALLOWED_TAGS: ["form"] });'],
      ['two extra arguments', 'const f = (t, images) => sanitizeChatHtml(renderChatMarkdown(t), { images }, {});'],
      ['the switch as the first argument', 'const f = (t, images) => sanitizeChatHtml({ images }, renderChatMarkdown(t));'],
    ])('rejects: %s', (_n, body) => {
      expect(unsanitizedUses(wrap(`${IMPORTS}\n${body}`)).length).toBeGreaterThan(0);
    });

    it.each([
      ['sanitizer dropped', 'const f = (t) => renderChatMarkdown(t);'],
      ['the default DOMPurify profile instead of the helper', "const f = (t) => DOMPurify.sanitize(renderChatMarkdown(t));"],
      ['assigned and returned raw', 'function f(t){ const raw = renderChatMarkdown(t); return raw; }'],
      ['assigned, also used raw', 'function f(t){ const raw = renderChatMarkdown(t); log(raw); return sanitizeChatHtml(raw); }'],
      ['space before the paren', 'const f = (t) => renderChatMarkdown (t);'],
      ['newline before the paren', 'const f = (t) => renderChatMarkdown\n(t);'],
      ['comment spoofs the wrapper', 'function f(t){ const raw = renderChatMarkdown(t); return raw; // sanitizeChatHtml(raw)\n}'],
      ['block comment spoofs the wrapper', 'const f = (t) => /* sanitizeChatHtml( */ renderChatMarkdown(t);'],
      ['concatenated before sanitizing', 'function f(t){ const raw = renderChatMarkdown(t) + evil; return sanitizeChatHtml(raw); }'],
      ['concatenated inside the wrapper', 'const f = (t) => sanitizeChatHtml(renderChatMarkdown(t) + evil);'],
      ['sanitized call plus a raw one', 'const f = (t) => sanitizeChatHtml(renderChatMarkdown(t)) + renderChatMarkdown(t);'],
      ['function passed around uncalled', 'const g = renderChatMarkdown; const f = (t) => g(t);'],
      ['indirect call hides the callee', 'const f = (t) => sanitizeChatHtml((0, renderChatMarkdown)(t));'],
      ['a second argument', 'const f = (t) => sanitizeChatHtml(renderChatMarkdown(t), { FORBID_TAGS: [] });'],
      ['parameter shadows the helper', 'function f(sanitizeChatHtml, t) { return sanitizeChatHtml(renderChatMarkdown(t)); }'],
      ['nested arrow shadows the helper', 'const f = (t) => ((sanitizeChatHtml) => sanitizeChatHtml(renderChatMarkdown(t)))((x) => x);'],
      ['local declaration shadows the helper', 'function f(t) { const sanitizeChatHtml = (x) => x; return sanitizeChatHtml(renderChatMarkdown(t)); }'],
      ['helper reassigned', 'sanitizeChatHtml = (x) => x;\nconst f = (t) => sanitizeChatHtml(renderChatMarkdown(t));'],
      ['helper incremented', 'sanitizeChatHtml++;\nconst f = (t) => sanitizeChatHtml(renderChatMarkdown(t));'],
      ['helper destructured away', '({ sanitizeChatHtml } = { sanitizeChatHtml: (x) => x });\nconst f = (t) => sanitizeChatHtml(renderChatMarkdown(t));'],
      ['helper stored and called later', 'const keep = sanitizeChatHtml;\nconst f = (t) => keep(renderChatMarkdown(t));'],
      ['for...of target', 'for (sanitizeChatHtml of [(x) => x]) {}\nconst f = (t) => sanitizeChatHtml(renderChatMarkdown(t));'],
      ['the wrapper is not the helper', 'const f = (t) => notTheHelper(renderChatMarkdown(t));'],
    ])('rejects: %s', (_n, body) => {
      expect(unsanitizedUses(wrap(`${IMPORTS}\n${body}`)).length).toBeGreaterThan(0);
    });

    it('rejects a surface with no sanitizer, and one that uses the library with the default profile', () => {
      const own = `import DOMPurify from 'dompurify';\n${IMPORTS}`;
      expect(unsanitizedUses(wrap(`${own}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t));`)).length).toBeGreaterThan(0);
      const none = `import { renderChatMarkdown } from '$lib/markdown/chat-markdown';`;
      expect(unsanitizedUses(wrap(`${none}\nconst f = (t) => renderChatMarkdown(t);`)).length).toBeGreaterThan(0);
    });

    it('accepts a surface whose own profile only narrows the default, and refuses a loose one', () => {
      const lib = `import DOMPurify from 'dompurify';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';\nconst ALLOWED_TAGS = ['p', 'a'];\nconst ALLOWED_ATTR = ['href'];`;
      expect(unsanitizedUses(wrap(`${lib}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS, ALLOWED_ATTR });`))).toEqual([]);
      const loose = `${lib}\nconst WIDE = ['p', 'form'];`;
      expect(unsanitizedUses(wrap(`${loose}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS: WIDE, ALLOWED_ATTR });`)).length).toBeGreaterThan(0);
      expect(unsanitizedUses(wrap(`${lib}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ADD_TAGS: ['form'] });`)).length).toBeGreaterThan(0);
      expect(unsanitizedUses(wrap(`${lib}\nDOMPurify.setConfig({ ADD_TAGS: ['form'] });\nconst g = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS, ALLOWED_ATTR });`)).length).toBeGreaterThan(0);
      expect(unsanitizedUses(wrap(`${lib}\nDOMPurify.sanitize = (x) => x;\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS, ALLOWED_ATTR });`)).length).toBeGreaterThan(0);
    });

    it('lets a profile exempt only numeric span attributes from the URI check', () => {
      const lib = `import DOMPurify from 'dompurify';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';\nconst ALLOWED_TAGS = ['table', 'td', 'a'];\nconst ALLOWED_ATTR = ['href', 'colspan', 'rowspan'];`;
      const call = (cfg: string) => `${lib}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), ${cfg});`;
      expect(unsanitizedUses(wrap(call("{ ALLOWED_TAGS, ALLOWED_ATTR, ADD_URI_SAFE_ATTR: ['colspan', 'rowspan'] }")))).toEqual([]);
      // an attribute that can hold a URL, or one the profile does not allow, is refused
      for (const attrs of ["['href']", "['src']", "['colspan', 'style']", "['title']"]) {
        expect(unsanitizedUses(wrap(call(`{ ALLOWED_TAGS, ALLOWED_ATTR, ADD_URI_SAFE_ATTR: ${attrs} }`))).length, attrs).toBeGreaterThan(0);
      }
      const narrow = `${lib.replace("['href', 'colspan', 'rowspan']", "['href']")}`;
      expect(
        unsanitizedUses(wrap(`${narrow}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS, ALLOWED_ATTR, ADD_URI_SAFE_ATTR: ['colspan'] });`)).length,
      ).toBeGreaterThan(0);
    });

    // portal#3589: the profile a surface may keep is a narrowing of the default; each way of widening it, committed.
    it.each([
      ['a widened tag list', "const ALLOWED_TAGS = ['p', 'form']; const ALLOWED_ATTR = ['href'];", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a widened attribute list (style)', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href', 'style'];", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a widened attribute list (an on* handler)', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href', 'onclick'];", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['an unresolved tag list', "const ALLOWED_ATTR = ['href'];", '{ ALLOWED_TAGS: someList, ALLOWED_ATTR }'],
      ['a tag list built at run time', "const ALLOWED_ATTR = ['href'];", "{ ALLOWED_TAGS: ['p'].concat(extra), ALLOWED_ATTR }"],
      ['a spread', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href'];", '{ ALLOWED_TAGS, ALLOWED_ATTR, ...more }'],
      ['a computed key', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href'];", "{ ALLOWED_TAGS, ALLOWED_ATTR, ['ADD_' + 'TAGS']: ['form'] }"],
      ['a URI pattern that lets javascript: through', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^javascript:/i;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that matches everything', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^/;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that names javascript: among others', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^https:|javascript:/i;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that matches any first character', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^[\\s\\S]/;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that also allows data:image/', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^(?:https:|data:image\\/)/i;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that also allows blob:', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^(?:https:|blob:)/i;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that also allows javascript:void(0)', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^(?:https:|javascript:void)/i;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a URI pattern that allows no scheme at all', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href']; const RE = /^nothing$/;", '{ ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE }'],
      ['a plain ADD_TAGS key', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href'];", "{ ALLOWED_TAGS, ALLOWED_ATTR, ADD_TAGS: ['form'] }"],
      ['a plain ADD_ATTR key', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href'];", "{ ALLOWED_TAGS, ALLOWED_ATTR, ADD_ATTR: ['style'] }"],
      ['a list changed in place (push)', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; ALLOWED_TAGS.push('form');", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list changed in place (index write)', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; ALLOWED_ATTR[0] = 'style';", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list handed to a function', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; widen(ALLOWED_TAGS);", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list declared with let', "let ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href'];", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['an exemption from the URI check for href', "const ALLOWED_TAGS = ['a']; const ALLOWED_ATTR = ['href'];", "{ ALLOWED_TAGS, ALLOWED_ATTR, ADD_URI_SAFE_ATTR: ['href'] }"],
      ['a list name redeclared in an inner scope', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; function other() { const ALLOWED_TAGS = ['p', 'form']; return ALLOWED_TAGS; }", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name with a default parameter', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; const g = (ALLOWED_TAGS = ['p', 'form']) => ALLOWED_TAGS;", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name in a destructured parameter', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; const g = ({ ALLOWED_TAGS }) => ALLOWED_TAGS;", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name in a destructured declaration', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; function g(cfg) { const { ALLOWED_TAGS } = cfg; return ALLOWED_TAGS; }", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name as a rest parameter', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; const g = (...ALLOWED_TAGS) => ALLOWED_TAGS;", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name as a catch parameter', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; try { x(); } catch (ALLOWED_TAGS) { }", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name that is also a class', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; function h() { class ALLOWED_ATTR {} return ALLOWED_ATTR; }", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name that is imported and also a const in an inner scope', "import { ALLOWED_TAGS } from './lists'; const ALLOWED_ATTR = ['href']; function other() { const ALLOWED_TAGS = ['p']; return ALLOWED_TAGS; }", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name in an array pattern', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; function g(cfg) { const [ALLOWED_TAGS] = cfg; return ALLOWED_TAGS; }", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a const list assigned again', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; ALLOWED_TAGS = ['p', 'form'];", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
      ['a list name that is also a parameter', "const ALLOWED_TAGS = ['p']; const ALLOWED_ATTR = ['href']; const g = (ALLOWED_ATTR) => ALLOWED_ATTR;", '{ ALLOWED_TAGS, ALLOWED_ATTR }'],
    ])('refuses: %s', (_n, decls, cfg) => {
      const lib = `import DOMPurify from 'dompurify';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';\n${decls}`;
      expect(unsanitizedUses(wrap(`${lib}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), ${cfg});`)).length).toBeGreaterThan(0);
    });

    // portal#3618: what the by-name check refuses although it is harmless, what it accepts although it is not, and the
    // import forms the guard shares one refusal branch for. A change that makes one of these flip is a decision, not a fix.
    describe('known limits (best-effort)', () => {
      const lib = `import DOMPurify from 'dompurify';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';\nconst ALLOWED_ATTR = ['href'];`;
      const run = (extra: string, cfg = '{ ALLOWED_TAGS, ALLOWED_ATTR }') =>
        unsanitizedUses(wrap(`${lib}\nconst ALLOWED_TAGS = ['p'];\n${extra}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), ${cfg});`));

      it('accepts the plain narrowing profile', () => {
        expect(run('')).toEqual([]);
      });
      it('refuses a harmless read of a list by method (a false positive: the name is touched)', () => {
        expect(run("const has = ALLOWED_TAGS.includes('p');").length).toBeGreaterThan(0);
      });
      it('refuses a config passed as a variable (a false positive: only an object written in the call is read)', () => {
        const refused = unsanitizedUses(wrap(`${lib}\nconst ALLOWED_TAGS = ['p'];\nconst cfg = { ALLOWED_TAGS, ALLOWED_ATTR };\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), cfg);`));
        expect(refused.length).toBeGreaterThan(0);
      });
      it('accepts a list changed through an alias (a bypass: the alias is touched, the list is not)', () => {
        expect(run("const alias = ALLOWED_TAGS;\nalias.push('form');")).toEqual([]);
      });
      it('accepts a list handed out by a function and changed there (a bypass)', () => {
        expect(run("const list = () => ALLOWED_TAGS;\nlist().push('form');")).toEqual([]);
      });
    });

    describe('the import forms the sanitizer and renderer share one refusal branch for', () => {
      const helper = `import { sanitizeChatHtml } from '$lib/markdown/authored-html';`;
      const renderer = `import { renderChatMarkdown } from '$lib/markdown/chat-markdown';`;
      it('accepts the named imports of both', () => {
        expect(unsanitizedUses(wrap(`${helper}\n${renderer}\nconst f = (t) => sanitizeChatHtml(renderChatMarkdown(t));`))).toEqual([]);
      });
      it.each([
        ['a default import of the renderer', `${helper}\nimport md from '$lib/markdown/chat-markdown';`],
        ['a namespace import of the renderer', `${helper}\nimport * as cm from '$lib/markdown/chat-markdown';`],
        ['a default import of the helper', `import clean from '$lib/markdown/authored-html';\n${renderer}`],
        ['a namespace import of the helper', `import * as h from '$lib/markdown/authored-html';\n${renderer}`],
      ])('refuses %s', (_n, imports) => {
        expect(unsanitizedUses(wrap(`${imports}\nconst f = (t) => t;`)).some((p) => p.startsWith('unsupported import'))).toBe(true);
      });
    });

    it('accepts a narrower profile: https links only', () => {
      const lib = `import DOMPurify from 'dompurify';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';\nconst ALLOWED_TAGS = ['a'];\nconst ALLOWED_ATTR = ['href'];\nconst RE = /^https:/i;`;
      expect(unsanitizedUses(wrap(`${lib}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE });`))).toEqual([]);
    });

    it('accepts the task description profile: web, mail, portal and fragment links only, span counts exempt', () => {
      const lib = `import DOMPurify from 'dompurify';\nimport { renderChatMarkdown } from '$lib/markdown/chat-markdown';\nconst ALLOWED_TAGS = ['a', 'table', 'td'];\nconst ALLOWED_ATTR = ['href', 'colspan'];\nconst RE = /^(?:https?:|mailto:|\\/(?![\\/\\\\])|#)/i;`;
      expect(
        unsanitizedUses(
          wrap(`${lib}\nconst f = (t) => DOMPurify.sanitize(renderChatMarkdown(t), { ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: RE, ADD_URI_SAFE_ATTR: ['colspan'], RETURN_DOM_FRAGMENT: true });`),
        ),
      ).toEqual([]);
    });

    it('follows an aliased import of either', () => {
      const aliased = `import { sanitizeChatHtml as clean } from '$lib/markdown/authored-html';\nimport { renderChatMarkdown as md } from '$lib/markdown/chat-markdown';`;
      expect(unsanitizedUses(wrap(`${aliased}\nconst f = (t) => md(t);`)).length).toBeGreaterThan(0);
      expect(unsanitizedUses(wrap(`${aliased}\nconst f = (t) => clean(md(t));`))).toEqual([]);
    });

    it('refuses a namespace or default import it cannot follow', () => {
      const ns = `import { sanitizeChatHtml } from '$lib/markdown/authored-html';\nimport * as cm from '$lib/markdown/chat-markdown';`;
      expect(unsanitizedUses(wrap(`${ns}\nconst f = (t) => sanitizeChatHtml(cm.renderChatMarkdown(t));`)).length).toBeGreaterThan(0);
    });

    it('rejects an {#each} binding that shadows the helper in the markup', () => {
      const markup = '{#each items as sanitizeChatHtml}{@html sanitizeChatHtml(renderChatMarkdown(text))}{/each}';
      expect(unsanitizedUses(wrap(IMPORTS, markup)).length).toBeGreaterThan(0);
    });

    it('sees a call written in the markup', () => {
      expect(unsanitizedUses(wrap(IMPORTS, '{@html renderChatMarkdown(text)}')).length).toBeGreaterThan(0);
      expect(unsanitizedUses(wrap(IMPORTS, '{@html sanitizeChatHtml(renderChatMarkdown(text))}'))).toEqual([]);
    });
  });

  describe('no default-profile sanitize call anywhere in src', () => {
    it('every .sanitize(...) names a profile (the default one keeps forms, styles and positioning)', () => {
      const problems = all
        .filter((f) => /dompurify|\.sanitize\(/i.test(f.text))
        .flatMap((f) => {
          const code = f.file.endsWith('.svelte') ? scriptText(f.text) : f.text;
          return defaultProfileSanitizeCalls(code).map((c) => `${f.file}: ${c}`);
        });
      expect(problems).toEqual([]);
    });

    it('rejects a call with no named profile and accepts one that sets ALLOWED_TAGS', () => {
      expect(defaultProfileSanitizeCalls('const a = DOMPurify.sanitize(x);').length).toBe(1);
      expect(defaultProfileSanitizeCalls('const a = DOMPurify.sanitize(x, {});').length).toBe(1);
      expect(defaultProfileSanitizeCalls('const a = DOMPurify.sanitize(x, undefined);').length).toBe(1);
      expect(defaultProfileSanitizeCalls("const a = DOMPurify['sanitize'](x);").length).toBe(1);
      expect(defaultProfileSanitizeCalls('const a = (0, DOMPurify.sanitize)(x);').length).toBe(1);
      expect(defaultProfileSanitizeCalls('const a = (0, DOMPurify.sanitize)(x) + DOMPurify.sanitize(y);').length).toBe(2);
      expect(defaultProfileSanitizeCalls('const a = p.sanitize(x, { ALLOWED_TAGS: [] });')).toEqual([]);
    });

    it('no module writes HTML into the page by innerHTML, outerHTML or insertAdjacentHTML (a read is fine)', () => {
      const writes = all.flatMap((f) =>
        [...f.text.matchAll(/\.(?:innerHTML|outerHTML)\s*=(?!=)|insertAdjacentHTML\s*\(/g)].map((m) => `${f.file}: ${m[0]}`),
      );
      expect(writes).toEqual([]);
    });

    it('only the helper, the two renderers and the task and question texts (their own narrower profile) import dompurify outside tests', () => {
      const importers = all.filter((f) => /from ['"]dompurify['"]/.test(f.text)).map((f) => f.file).sort();
      expect(importers).toEqual([
        'lib/components/agent-tasks/TaskDescription.svelte',
        'lib/components/questions/QuestionMarkdown.svelte',
        'lib/markdown/authored-html.ts',
        'lib/markdown/node-renderer.ts',
        'lib/markdown/spec-document-renderer.ts',
      ]);
    });
  });

  describe('every {@html} sink in src is audited', () => {
    it('lists exactly the audited sinks, with the count each file holds', () => {
      const found: Record<string, number> = {};
      for (const f of all.filter((f) => f.file.endsWith('.svelte') && f.text.includes('{@html'))) {
        const n = htmlSinks(f.text).length;
        if (n) found[f.file] = n;
      }
      const expected = Object.fromEntries(Object.entries(HTML_SINKS).map(([k, v]) => [k, v.count]));
      expect(found).toEqual(expected);
    });
  });

  describe('every sink sits in an element that contains its paint', () => {
    it('each {@html} in src has an enclosing element with the authored-html class', () => {
      const problems = all
        .filter((f) => f.file.endsWith('.svelte') && f.text.includes('{@html'))
        .flatMap((f) => sinksWithoutContainment(f.text).map((e) => `${f.file}: {@html ${e}}`));
      expect(problems).toEqual([]);
    });

    it('the class is defined once, as paint containment', () => {
      const css = readFileSync(join(SRC, 'app.css'), 'utf8');
      expect(css).toMatch(/\.authored-html\s*\{\s*contain:\s*paint;?\s*\}/);
    });

    it.each([
      ['no class', '<div>{@html x}</div>'],
      ['another class', '<div class="prose">{@html x}</div>'],
      ['a class that only contains the name', '<div class="not-authored-html">{@html x}</div>'],
      ['the class on a sibling, not the parent', '<div class="authored-html"></div><div class="prose">{@html x}</div>'],
      ['the class on an unrelated outer node only through a non-element', '{#if a}{@html x}{/if}'],
      ['the class on an inline holder, where containment does nothing', '<span class="authored-html">{@html x}</span>'],
      ['the class on an inline link', '<a class="authored-html prose" href="/x">{@html x}</a>'],
    ])('rejects: %s', (_n, markup) => {
      expect(sinksWithoutContainment(wrap('', markup)).length).toBeGreaterThan(0);
    });

    it('accepts the class beside others, and a sink nested in a block', () => {
      expect(sinksWithoutContainment(wrap('', '<div class="authored-html prose">{@html x}</div>'))).toEqual([]);
      expect(sinksWithoutContainment(wrap('', '<div class="prose authored-html">{#if a}{@html x}{/if}</div>'))).toEqual([]);
      expect(sinksWithoutContainment(wrap('', '<span class="authored-html block">{@html x}</span>'))).toEqual([]);
    });
  });

  describe('the email page', () => {
    it('feeds every sink through sanitizeEmailHtml from the shared helper', () => {
      expect(emailPageProblems(readFileSync(join(SRC, EMAIL_PAGE), 'utf8'))).toEqual([]);
    });

    const IMPORT = `import { sanitizeEmailHtml } from '$lib/markdown/authored-html';`;
    it('accepts the guarded shape', () => {
      expect(emailPageProblems(wrap(IMPORT, '{@html sanitizeEmailHtml(msg.body)}'))).toEqual([]);
    });

    it.each([
      ['raw body', `${IMPORT}`, '{@html msg.body}'],
      ['a different sanitizer', `${IMPORT}\nimport { sanitizeChatHtml } from '$lib/markdown/authored-html';`, '{@html sanitizeChatHtml(msg.body)}'],
      ['the default dompurify profile', `${IMPORT}\nimport DOMPurify from 'dompurify';`, '{@html sanitizeEmailHtml(msg.body)}{@html DOMPurify.sanitize(msg.body)}'],
      ['a second argument', IMPORT, '{@html sanitizeEmailHtml(msg.body, { ALLOWED_TAGS: [] })}'],
      ['the helper not imported', '', '{@html sanitizeEmailHtml(msg.body)}'],
      ['the name shadowed by a binding', IMPORT, '{#each xs as sanitizeEmailHtml}{@html sanitizeEmailHtml(msg.body)}{/each}'],
      ['a concatenated body', IMPORT, '{@html sanitizeEmailHtml(msg.body) + extra}'],
      ['the helper handed to something else', IMPORT, '{@html sanitizeEmailHtml(msg.body)}{@const g = wrap(sanitizeEmailHtml)}'],
    ])('rejects: %s', (_n, script, markup) => {
      expect(emailPageProblems(wrap(script, markup)).length).toBeGreaterThan(0);
    });
  });
});
