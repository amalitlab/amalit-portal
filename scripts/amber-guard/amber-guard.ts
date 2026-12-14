import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { parseFragment } from 'parse5';
import { marked } from 'marked';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { localClassConstants, type Variant } from './local-class-constants';
export { parseAmberPalette } from './palette';

// Support evidence is process-local and tied to collector object identity;
// copied or serialized findings cannot prove an anchor and fail closed.
export type Finding = { file: string; kind: 'weak' | 'unresolved'; signature: string };
export type SupportAnchor = { theme: 'light'; ancestorStartTag: string; backgroundClass: string };
export type Exception = Finding & { reason: string; count?: number; support?: SupportAnchor };

type ProvenAnchor = { startTag: string; classes: string[]; unambiguous: boolean };
const supportedBackgroundClasses = new Set(['bg-white', 'bg-amber-50', 'bg-amber-100']);
const evidence = new WeakMap<Finding, ProvenAnchor[]>();
// Null means the collector could not locate that finding and cannot rule it
// out as a second descendant of a supported anchor.
const possibleAncestors = new WeakMap<Finding, string[] | null>();

type Node = { type?: string; start?: number; end?: number; name?: string; value?: unknown; expression?: Node; [key: string]: unknown };

// A class expression is statically closed only if all of its possible output
// fragments are literals. Conditions choose branches; they do not supply text.
function closed(expression: Node | undefined, look = false): boolean {
  if (look) expression = unwrapTs(expression);
  if (!expression) return false;
  switch (expression.type) {
    case 'Literal': return typeof expression.value === 'string' || typeof expression.value === 'boolean' || expression.value === null;
    case 'ConditionalExpression': return closed(expression.consequent as Node, look) && closed(expression.alternate as Node, look);
    case 'LogicalExpression': return closed(expression.left as Node, look) && closed(expression.right as Node, look);
    case 'BinaryExpression': return expression.operator === '+' && staticSvelteString(expression, look) !== null;
    // Interpolation can assemble tokens across several fragments. Keep it
    // unresolved rather than treating each fragment as a complete class.
    case 'TemplateLiteral': return (expression.expressions as Node[]).length === 0;
    default: return false;
  }
}

// #3244: TypeScript wrappers carry no value of their own. Only `style:color`
// directives look through them; every other caller keeps its conservative read.
const TS_WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression']);
function unwrapTs(expression: Node | undefined): Node | undefined {
  let current = expression;
  while (current && TS_WRAPPERS.has(current.type ?? '')) current = current.expression;
  return current;
}

function staticSvelteString(expression: Node | undefined, look = false): string | null {
  if (look) expression = unwrapTs(expression);
  if (!expression) return null;
  if (expression.type === 'Literal' && typeof expression.value === 'string') return expression.value;
  if (expression.type === 'TemplateLiteral' && Array.isArray(expression.expressions) && expression.expressions.length === 0 && Array.isArray(expression.quasis)) {
    const quasi = expression.quasis[0] as { value?: { cooked?: unknown } } | undefined;
    return typeof quasi?.value?.cooked === 'string' ? quasi.value.cooked : null;
  }
  if (expression.type === 'BinaryExpression' && expression.operator === '+') {
    const left = staticSvelteString(expression.left as Node, look);
    const right = staticSvelteString(expression.right as Node, look);
    return left === null || right === null ? null : left + right;
  }
  return null;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
const signature = (source: string, start: number) => normalize(source.slice(source.lastIndexOf('\n', start - 1) + 1, source.indexOf('\n', start) < 0 ? source.length : source.indexOf('\n', start)));

/** Inspect production source. A weak token is a candidate, not proof of a defect. */
export function inspectSource(file: string, source: string, colors: readonly string[]): Finding[] {
  if (!Array.isArray(colors) || colors.length !== 5 || colors.some((color) => !/^#[\da-f]{6}$/i.test(color))) throw new Error('A valid five-stop amber palette is required');
  const hex = colors.map((color) => color.slice(1)).join('|');
  const weakColor = new RegExp(`^(?:#(?:${hex})|var\\(\\s*--color-amber-(?:50|[1-7]00)(?:\\s*,[^)]*)?\\s*\\))$`, 'i');
  const isWeakColor = (value: string) => weakColor.test(value.trim().replace(/\s*!important\s*$/i, ''));
  const literalFill = new RegExp(`^#(?:${hex})$`, 'i');
  const weakFillPart = new RegExp(`#(?:${hex})(?![\\da-f])`, 'i');
  const isWeakFill = (value: string) => literalFill.test(value.trim());
  const weakColorPart = new RegExp(`(?:#(?:${hex})(?![\\da-f])|--color-amber-(?:50|[1-7]00)\\b)`, 'i');
  const weakSvelteBranch = (expression: Node | undefined, look = false): boolean => {
    if (look) expression = unwrapTs(expression);
    if (!expression) return false;
    const literal = staticSvelteString(expression, look);
    if (literal !== null) return isWeakColor(literal);
    // #3244: closed() accepts a logical expression, so its operands must be read for weak values too.
    if (look && expression.type === 'LogicalExpression') return weakSvelteBranch(expression.left as Node, look) || weakSvelteBranch(expression.right as Node, look);
    return expression.type === 'ConditionalExpression' && (weakSvelteBranch(expression.consequent as Node, look) || weakSvelteBranch(expression.alternate as Node, look));
  };
  // #3242: the strings a `style:color` expression can render. `open` marks an
  // alternative that cannot be enumerated; the known ones are still assessed.
  type Values = { values: string[]; open: boolean };
  const colorValues = (expression: Node | undefined): Values => {
    expression = unwrapTs(expression);
    if (!expression) return { values: [], open: true };
    const literal = staticSvelteString(expression, true);
    if (literal !== null) return { values: [literal], open: false };
    if (expression.type === 'Literal') {
      if (expression.value === null) return { values: [''], open: false };
      return typeof expression.value === 'boolean' ? { values: [String(expression.value)], open: false } : { values: [], open: true };
    }
    const both = (a: Node, b: Node): Values => { const x = colorValues(a); const y = colorValues(b); return { values: [...x.values, ...y.values], open: x.open || y.open }; };
    if (expression.type === 'ConditionalExpression') return both(expression.consequent as Node, expression.alternate as Node);
    if (expression.type === 'LogicalExpression') return both(expression.left as Node, expression.right as Node);
    return { values: [], open: true };
  };
  const MAX_ASSEMBLED = 64;
  /** Assemble a multipart value: whether any known combination is weak, and whether any part is unproven. */
  const assembledColor = (parts: Node[]): { weak: boolean; open: boolean } => {
    let acc: string[] = [''];
    let open = false;
    for (const part of parts) {
      const options = part?.type === 'Text' ? { values: [String(part.data ?? '')], open: false } : part?.type === 'ExpressionTag' ? colorValues(part.expression) : { values: [], open: true };
      open ||= options.open;
      const distinct = [...new Set(options.values)];
      // Bound the work before enumerating, then judge the cap on distinct results.
      if (acc.length * distinct.length > MAX_ASSEMBLED * MAX_ASSEMBLED) return { weak: false, open: true };
      acc = [...new Set(acc.flatMap((prefix) => distinct.map((option) => prefix + option)))];
      if (acc.length > MAX_ASSEMBLED) return { weak: false, open: true };
    }
    return { weak: acc.some((value) => isWeakColor(value) || weakColorPart.test(value)), open };
  };
  const findings: Finding[] = [];
  const positions = new WeakMap<Finding, number>();
  const withPosition = (finding: Finding, position: number): Finding => { positions.set(finding, position); return finding; };
  let svelteFragment: unknown;
  const rawWeak: { start: number; finding: Finding }[] = [];
  const decodedMarkupRanges: Array<[number, number]> = [];
  const staticRanges: Array<[number, number]> = [];
  const dynamicRanges: Array<[number, number]> = [];
  const encodedTokens = (value: string, start: number, end: number): void => {
    const raw = source.slice(start, end);
    const rawCounts = new Map<string, number>();
    for (const token of raw.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
      const prefix = raw.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
      const key = prefix + token[0];
      rawCounts.set(key, (rawCounts.get(key) ?? 0) + 1);
    }
    for (const token of value.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
      const prefix = value.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
      if (prefix.split(':').includes('dark')) continue;
      const key = prefix + token[0];
      const count = rawCounts.get(key) ?? 0;
      if (count) { rawCounts.set(key, count - 1); continue; }
      findings.push(withPosition({ file, kind: 'weak', signature: `encoded ${token[0]} @ ${normalize(source.slice(start, end))}` }, start));
    }
  };
  // Scan whole source, including script-built classes and light-mode variants.
  // Comments are conservative hits; only a dark variant is outside this guard.
  for (const match of (file.endsWith('.json') ? [] : source.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g))) {
    const prefix = source.slice(source.lastIndexOf('\n', match.index - 1) + 1, match.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
    if (prefix.split(':').includes('dark')) continue;
    rawWeak.push({ start: match.index, finding: withPosition({ file, kind: 'weak', signature: `${match[0]} @ ${signature(source, match.index)}` }, match.index) });
  }
  const darkRanges: Array<[number, number]> = [];
  const inspectCss = (css: string, offset: number): void => {
    const root = postcss.parse(css, { from: file });
    root.walkRules((rule) => {
      // Nested rules require composition with their parent; never exempt them.
      for (let parent: postcss.Node | undefined = rule.parent; parent; parent = parent.parent) if (parent.type === 'rule') return;
      let rooted = false;
      try {
        const selectors = selectorParser().astSync(rule.selector);
        rooted = selectors.nodes.length > 0 && selectors.nodes.every((selector) => {
          const nodes = selector.nodes.filter((node) => node.type !== 'comment');
          return nodes.length >= 3 && nodes[0].type === 'class' && nodes[0].value === 'dark' &&
            nodes[1].type === 'combinator' && [' ', '>'].includes(nodes[1].value);
        });
      } catch { return; } // Unparseable selectors remain candidates.
      if (!rooted) return;
      // Only direct declarations: nested selectors can escape or alter the root.
      for (const child of rule.nodes) {
        if (child.type === 'decl' && child.source?.start?.offset !== undefined && child.source.end?.offset !== undefined)
          darkRanges.push([offset + child.source.start.offset, offset + child.source.end.offset + 1]);
      }
    });
  };
  if (file.endsWith('.css')) inspectCss(source, 0);
  if (file.endsWith('.svelte')) {
    const css = parse(source, { modern: true }).css?.content;
    if (css) inspectCss(css.styles, css.start);
  }
  if (/\.(?:html|svg)$/.test(file)) {
    type StyleNode = { tagName?: string; childNodes?: StyleNode[]; content?: StyleNode; sourceCodeLocation?: { startTag?: { endOffset: number }; endTag?: { startOffset: number } } };
    const visitStyles = (node: StyleNode): void => {
      if (node.tagName === 'style') {
        const start = node.sourceCodeLocation?.startTag?.endOffset;
        const end = node.sourceCodeLocation?.endTag?.startOffset;
        if (start === undefined || end === undefined) throw new Error(`Unparseable style element in ${file}`);
        inspectCss(source.slice(start, end), start);
      }
      for (const child of node.childNodes ?? []) visitStyles(child);
      if (node.content) visitStyles(node.content);
    };
    visitStyles(parseFragment(source, { sourceCodeLocationInfo: true }) as StyleNode);
  }
  for (const match of source.matchAll(new RegExp(`(?<![\\w-])color\\s*:\\s*(?:var\\(\\s*--color-amber-(?:50|[1-7]00)(?:\\s*,[^)]*)?\\s*\\)|#(?:${hex})(?![\\da-f]))`, 'gi'))) {
    if (!darkRanges.some(([start, end]) => match.index >= start && match.index < end)) findings.push(withPosition({ file, kind: 'weak', signature: `${normalize(match[0])} @ ${signature(source, match.index)}` }, match.index));
  }
  for (const match of source.matchAll(new RegExp(`(?<![\\w-])text-(?:\\[#(?:${hex})\\]|\\[var\\(--color-amber-(?:50|[1-7]00)\\)\\]|\\(--color-amber-(?:50|[1-7]00)\\))`, 'gi'))) {
    const prefix = source.slice(source.lastIndexOf('\n', match.index - 1) + 1, match.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
    if (!prefix.split(':').includes('dark')) findings.push(withPosition({ file, kind: 'weak', signature: `${match[0]} @ ${signature(source, match.index)}` }, match.index));
  }
  // A partial dynamically built text class cannot be proven safe from tokens.
  const partials = [...source.matchAll(/(?<![\w-])(?:text-(?:amber-)?(?=\$\{|\{|['"`]\s*\+)|['"`]text['"`]\s*\+|text\$\{)/g)]
    .map((match) => ({ index: match.index, length: match[0].length }));
  if (/\.(?:html|svg|md)$/.test(file)) {
    type MarkupNode = { tagName?: string; namespaceURI?: string; childNodes?: MarkupNode[]; content?: MarkupNode; attrs?: { name: string; value: string }[]; sourceCodeLocation?: { attrs?: Record<string, { startOffset: number; endOffset: number }> } };
    const seenAttributes = new Set<number>();
    const scanMarkup = (markup: string, offset: number | null, excluded: Array<[number, number]> = [], unmappedCode = false) => {
      const errors: string[] = [];
      const tree = parseFragment(markup, { sourceCodeLocationInfo: true, onParseError: (error) => errors.push(error.code) });
      if (errors.some((error) => error !== 'missing-semicolon-after-character-reference')) findings.push({ file, kind: 'unresolved', signature: `unparseable markup @ ${normalize(markup)}` });
      const visit = (node: MarkupNode): void => {
        if (!file.endsWith('.md') && node.namespaceURI === 'http://www.w3.org/2000/svg' && ['text', 'tspan'].includes(node.tagName ?? '')) {
          const fill = node.attrs?.find((attr) => attr.name === 'fill');
          const loc = node.sourceCodeLocation?.attrs?.fill;
          if (fill && loc && isWeakFill(fill.value)) findings.push({ file, kind: 'weak', signature: `fill @ ${normalize(markup.slice(loc.startOffset, loc.endOffset))}` });
        }
        for (const attr of node.attrs ?? []) if (attr.name === 'class') {
          const loc = node.sourceCodeLocation?.attrs?.class;
          if (!loc) { findings.push({ file, kind: 'unresolved', signature: `missing class location @ ${normalize(markup.slice(0, 160))}` }); continue; }
          const attrRaw = markup.slice(loc.startOffset, loc.endOffset);
          // Plain classes are already scanned directly from the source; only
          // encoded classes need a source mapping for the parsed value.
          if (!/&(?:#|[a-z])/i.test(attrRaw)) continue;
          // marked normalizes CRLF and strips block/list prefixes. Only map an
          // attribute back when its spelling is unique; ambiguity fails closed.
          const first = offset === null ? source.indexOf(attrRaw) : offset + loc.startOffset;
          // Defensive: current valid-token paths hit the newline or duplicate guards first when the only match is excluded.
          if (first < 0 || (offset === null && (unmappedCode || /[\r\n]/.test(attrRaw) || source.indexOf(attrRaw, first + 1) >= 0 || excluded.some(([left, right]) => first >= left && first < right)))) {
            findings.push({ file, kind: 'unresolved', signature: `ambiguous Markdown class @ ${normalize(attrRaw)}` });
            continue;
          }
          const start = first, end = start + attrRaw.length;
          if (seenAttributes.has(start)) continue;
          seenAttributes.add(start);
          const raw = source.slice(start, end);
          if (/&(?:#|[a-z])/i.test(raw)) {
            decodedMarkupRanges.push([start, end]);
            if (/&[a-z][a-z\d]*;?/i.test(raw)) findings.push({ file, kind: 'unresolved', signature: `encoded HTML class @ ${signature(source, start)}` });
            for (const token of attr.value.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
              const prefix = attr.value.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
              if (!prefix.split(':').includes('dark')) findings.push({ file, kind: 'weak', signature: `encoded ${token[0]} @ ${normalize(raw)}` });
            }
          }
        }
        for (const child of node.childNodes ?? []) visit(child);
        if (node.content) visit(node.content);
      };
      visit(tree as MarkupNode);
    };
    if (file.endsWith('.md')) {
      const tokens = marked.lexer(source);
      const codeRanges: Array<[number, number]> = [];
      const commentRanges: Array<[number, number]> = [...source.matchAll(/<!--[\s\S]*?-->/g)].map((match) => [match.index, match.index + match[0].length]);
      let unmappedCode = false;
      // marked normalizes CRLF and lone CR to LF, so a code token's raw text is
      // searched in the normalized view and its ranges mapped back to source
      // offsets. A token found in neither view stays unmapped and fails closed.
      const normalized = source.replace(/\r\n?/g, '\n');
      const toSource: number[] = [];
      for (let i = 0; i < source.length; i++) {
        toSource.push(i);
        if (source[i] === '\r' && source[i + 1] === '\n') i++;
      }
      toSource.push(source.length);
      marked.walkTokens(tokens, (token) => {
        if (token.type !== 'code' && token.type !== 'codespan') return;
        if (!normalized.includes(token.raw)) { unmappedCode = true; return; }
        let start = 0;
        while ((start = normalized.indexOf(token.raw, start)) >= 0) {
          codeRanges.push([toSource[start], toSource[start + token.raw.length]]);
          start += token.raw.length;
        }
      });
      const offsets = new Map<string, number>();
      marked.walkTokens(tokens, (token) => {
        if (token.type !== 'html') return;
        const isComment = token.raw.trimStart().startsWith('<!--');
        const from = offsets.get(token.raw) ?? 0;
        let offset = source.indexOf(token.raw, from);
        while (offset >= 0 && (codeRanges.some(([left, right]) => offset >= left && offset < right) || (!isComment && commentRanges.some(([left, right]) => offset >= left && offset < right)))) offset = source.indexOf(token.raw, offset + 1);
        if (unmappedCode && offset >= 0 && source.indexOf(token.raw, offset + 1) >= 0) offset = -1;
        if (offset >= 0) offsets.set(token.raw, offset + token.raw.length);
        scanMarkup(token.raw, offset < 0 ? null : offset, [...codeRanges, ...commentRanges], unmappedCode);
      });
    } else scanMarkup(source, 0);
  }
  for (const { start, finding } of rawWeak) if (!decodedMarkupRanges.some(([left, right]) => start >= left && start < right)) findings.push(finding);
  // Preserve the old HTML partial-entity warning outside parsed class
  // attributes (including script strings); these are not treated as live markup.
  if (file.endsWith('.html')) for (const match of source.matchAll(/text-(?=&(?:#\d+|#x[\da-f]+|[\w]+);)/gi)) {
    if (!decodedMarkupRanges.some(([left, right]) => match.index >= left && match.index < right)) findings.push({ file, kind: 'unresolved', signature: `encoded HTML class @ ${signature(source, match.index)}` });
  }
  if (file.endsWith('.json')) {
    const visitJson = (value: unknown, path: string): void => {
      if (typeof value === 'string') {
        for (const token of value.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
          const prefix = value.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
          if (!prefix.split(':').includes('dark')) findings.push({ file, kind: 'weak', signature: `JSON ${path} @ ${normalize(value)}` });
        }
      } else if (Array.isArray(value)) value.forEach((entry, index) => visitJson(entry, `${path}[${index}]`));
      else if (value && typeof value === 'object') for (const [key, entry] of Object.entries(value)) visitJson(entry, `${path}.${key}`);
    };
    visitJson(JSON.parse(source), '$');
  }
  const inspectScript = (script: string, offset: number, colourOnly = false): void => {
    const ast = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') || file.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    if ((ast as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics?.length) throw new Error(`Unparseable script in ${file}`);
    const closedTs = (node: ts.Expression, unwrapTypes = false): boolean => {
      if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return true;
      if (ts.isParenthesizedExpression(node) || (unwrapTypes && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)))) return closedTs(node.expression, unwrapTypes);
      if (ts.isConditionalExpression(node)) return closedTs(node.whenTrue, unwrapTypes) && closedTs(node.whenFalse, unwrapTypes);
      if (ts.isBinaryExpression(node)) return node.operatorToken.kind === ts.SyntaxKind.PlusToken && staticTsString(node, unwrapTypes) !== null;
      return false;
    };
    const weakBranch = (node: ts.Expression, unwrapTypes = false): boolean => {
      if (ts.isParenthesizedExpression(node) || (unwrapTypes && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)))) return weakBranch(node.expression, unwrapTypes);
      const literal = staticTsString(node, unwrapTypes);
      if (literal !== null) return isWeakColor(literal);
      return ts.isConditionalExpression(node) && (weakBranch(node.whenTrue, unwrapTypes) || weakBranch(node.whenFalse, unwrapTypes));
    };
    const staticTsString = (node: ts.Expression, unwrapTypes = false): string | null => {
      if (ts.isStringLiteralLike(node)) return node.text;
      if (ts.isParenthesizedExpression(node) || (unwrapTypes && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)))) return staticTsString(node.expression, unwrapTypes);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = staticTsString(node.left, unwrapTypes);
        const right = staticTsString(node.right, unwrapTypes);
        return left === null || right === null ? null : left + right;
      }
      if (ts.isTemplateExpression(node)) {
        const parts = node.templateSpans.map((span) => staticTsString(span.expression, unwrapTypes));
        return parts.some((part) => part === null) ? null : node.head.text + node.templateSpans.map((span, i) => parts[i] + span.literal.text).join('');
      }
      return null;
    };
    const isUnresolvedStringAssembly = (node: ts.Expression): boolean => {
      if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) return isUnresolvedStringAssembly(node.expression);
      if (ts.isTemplateExpression(node)) return staticTsString(node, true) === null;
      return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken && staticTsString(node, true) === null;
    };
    const enclosedInStatic = (node: ts.Node): boolean => {
      let current = node;
      while (ts.isParenthesizedExpression(current.parent)) current = current.parent;
      const parent = current.parent;
      return (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.PlusToken && staticTsString(parent) !== null) || (ts.isTemplateSpan(parent) && ts.isTemplateExpression(parent.parent) && staticTsString(parent.parent) !== null);
    };
    // #3263: that regex needs `+` straight after the closing quote, so anything
    // between them hid the literal. Parentheses and type wrappers change nothing
    // at runtime, so find the literal that ends a left operand through them.
    const trailingLiteral = (node: ts.Expression): ts.LiteralLikeNode | null => {
      if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node)) return trailingLiteral(node.expression);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return trailingLiteral(node.right);
      if (ts.isTemplateExpression(node)) return node.templateSpans[node.templateSpans.length - 1].literal;
      return ts.isStringLiteralLike(node) ? node : null;
    };
    // Where the last `length` characters of a literal's value start in its raw
    // spelling: an escape is one character there, a line continuation none.
    const trailingStart = (raw: string, length: number): number => {
      const units = [...raw.slice(0, -1).matchAll(/\\(?:u\{[\da-fA-F]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|\r\n|[\s\S])|[\s\S]/g)];
      let i = units.length;
      while (length > 0 && i > 0) if (!/^\\[\r\n\u2028\u2029]/.test(units[--i][0])) length--;
      return units[i]?.index ?? 0;
    };
    const addPartial = (literal: ts.LiteralLikeNode): void => {
      const prefix = literal.text === 'text' ? 'text' : /(?<![\w-])text-(?:amber-)?$/.exec(literal.text)?.[0];
      if (!prefix) return;
      const end = offset + literal.end;
      const start = offset + literal.getStart(ast);
      const index = start + trailingStart(source.slice(start, end), prefix.length);
      // The regex, or an earlier visit, may have counted this very prefix.
      // An earlier one in the same literal is a separate occurrence.
      if (partials.some((partial) => partial.index < end && partial.index + partial.length > index)) return;
      partials.push({ index, length: end - index });
    };
    const visit = (node: ts.Node): void => {
      // Ahead of the colour-only return: the regex covers every site too.
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const literal = trailingLiteral(node.left);
        if (literal) addPartial(literal);
      }
      if (!colourOnly && ts.isVariableDeclaration(node) && node.initializer && ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const) && ts.isVariableStatement(node.parent.parent) && ts.isSourceFile(node.parent.parent.parent)) {
        const value = staticTsString(node.initializer);
        // A known but incomplete token can still be extended elsewhere.
        const incomplete = value !== null && (['text-amber-50', ...[1,2,3,4,5,6,7].map((n) => `text-amber-${n}00`)].some((token) =>
          Array.from({ length: token.length - 5 }, (_, i) => token.slice(0, i + 5)).some((prefix) => value.endsWith(prefix))) || /text(?:-(?:amber-)?)?\$?\{/.test(value));
        if (value !== null && !incomplete) {
          staticRanges.push([offset + node.initializer.getStart(ast), offset + node.initializer.end]);
        }
      }
      if (!colourOnly && ts.isStringLiteralLike(node)) {
        if (!enclosedInStatic(node)) encodedTokens(node.text, offset + node.getStart(ast), offset + node.end);
      }
      if (ts.isPropertyAssignment(node) && ((ts.isIdentifier(node.name) && node.name.text === 'color') || (ts.isStringLiteralLike(node.name) && node.name.text === 'color')) && weakBranch(node.initializer, true)) {
        findings.push(withPosition({ file, kind: 'weak', signature: `object color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` }, offset + node.getStart(ast)));
        if (!closedTs(node.initializer, true)) findings.push({ file, kind: 'unresolved', signature: `dynamic object color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      // An object colour assembled from a template literal or `+` with a part
      // that cannot be resolved may still become a weak colour (#3281). A bare
      // identifier or member stays silent, as it always has.
      else if (ts.isPropertyAssignment(node) && ((ts.isIdentifier(node.name) && node.name.text === 'color') || (ts.isStringLiteralLike(node.name) && node.name.text === 'color')) && isUnresolvedStringAssembly(node.initializer)) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic object color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (!colourOnly && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const value = staticTsString(node);
        if (value !== null) {
          if (!enclosedInStatic(node)) encodedTokens(value, offset + node.getStart(ast), offset + node.end);
        } else dynamicRanges.push([offset + node.getStart(ast), offset + node.end]);
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'color' && ts.isPropertyAccessExpression(node.left.expression) && node.left.expression.name.text === 'style') {
        if (weakBranch(node.right)) {
          findings.push(withPosition({ file, kind: 'weak', signature: `style color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` }, offset + node.getStart(ast)));
        }
        if (!closedTs(node.right)) {
          findings.push({ file, kind: 'unresolved', signature: `dynamic style color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
        }
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setProperty' && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'style' && node.arguments.length >= 2 && (!ts.isStringLiteralLike(node.arguments[0]) || node.arguments[0].text.toLowerCase() === 'color') && !closedTs(node.arguments[1])) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic style property @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setProperty' && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'style' && node.arguments.length >= 2 && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text.toLowerCase() === 'color' && weakBranch(node.arguments[1])) {
        findings.push(withPosition({ file, kind: 'weak', signature: `style color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` }, offset + node.getStart(ast)));
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'cssText' && ts.isPropertyAccessExpression(node.left.expression) && node.left.expression.name.text === 'style' && !closedTs(node.right)) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic cssText @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      // The new Svelte sites are gated for colour and cssText only; other
      // script checks remain with their existing expression-site coverage.
      if (colourOnly) { ts.forEachChild(node, visit); return; }
      if (ts.isTemplateExpression(node)) {
        const parts = node.templateSpans.map((span) => staticTsString(span.expression));
        if (parts.every((part) => part !== null)) {
          const value = node.head.text + node.templateSpans.map((span, index) => parts[index] + span.literal.text).join('');
          if (!enclosedInStatic(node)) encodedTokens(value, offset + node.getStart(ast), offset + node.end);
        } else dynamicRanges.push([offset + node.getStart(ast), offset + node.end]);
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'join' && ts.isArrayLiteralExpression(node.expression.expression)) {
        const parts = node.expression.expression.elements;
        if (parts.some((part) => ts.isStringLiteralLike(part) && /^(?:text|text-|text-amber|text-amber-)$/.test(part.text))) {
          const separator = node.arguments[0];
          const allStatic = parts.every(ts.isStringLiteralLike) && (!separator || ts.isStringLiteralLike(separator));
          const joined = allStatic ? parts.map((part) => (part as ts.StringLiteralLike).text).join(separator ? (separator as ts.StringLiteralLike).text : ',') : null;
          if (joined === null || /(?:^|\s)text-amber-(?:50|[1-7]00)(?:\s|$)/.test(joined)) {
            findings.push(withPosition({ file, kind: joined === null ? 'unresolved' : 'weak', signature: `assembled class @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` }, offset + node.getStart(ast)));
          }
        }
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment && !closedTs(node.right)) {
        const name = ts.isPropertyAccessExpression(node.left) ? node.left.name.text : ts.isElementAccessExpression(node.left) && node.left.argumentExpression && ts.isStringLiteralLike(node.left.argumentExpression) ? node.left.argumentExpression.text : null;
        if (name === 'className') findings.push({ file, kind: 'unresolved', signature: `dynamic className @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
        if (name && ['innerHTML', 'outerHTML'].includes(name)) findings.push({ file, kind: 'unresolved', signature: `dynamic HTML @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ['add', 'replace', 'toggle'].includes(node.expression.name.text) && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'classList' && node.arguments.some((arg) => !closedTs(arg))) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic classList @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setAttribute' && node.arguments.length >= 2 && (!ts.isStringLiteralLike(node.arguments[0]) || ['class', 'style'].includes(node.arguments[0].text.toLowerCase())) && !closedTs(node.arguments[1])) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic setAttribute @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'insertAdjacentHTML' && node.arguments.length >= 2 && !closedTs(node.arguments[1])) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic HTML @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isJsxAttribute(node) && ['class', 'className'].includes(node.name.getText(ast)) && node.initializer && ts.isJsxExpression(node.initializer) && (!node.initializer.expression || !closedTs(node.initializer.expression))) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic JSX class @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isJsxSpreadAttribute(node)) {
        findings.push({ file, kind: 'unresolved', signature: `JSX spread @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  };
  if (file.endsWith('.svelte')) {
    const ast = parse(source, { modern: true }); // parse errors fail closed
    svelteFragment = ast.fragment;
    const resolveLocalClass = localClassConstants(source, ast);
    for (const script of [ast.instance, ast.module]) {
      if (script) {
        // Svelte's ESTree Program has source offsets at runtime, although its
        // public Program type omits them.
        const content = script.content as unknown as { start: number; end: number };
        if (!Number.isSafeInteger(content.start) || !Number.isSafeInteger(content.end) || content.start < 0 || content.end < content.start || content.end > source.length) throw new Error(`Missing script offsets in ${file}`);
        inspectScript(source.slice(content.start, content.end), content.start);
      }
    }
    const walk = (value: unknown): void => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) { value.forEach(walk); return; }
      const node = value as Node;
      const inspectExpression = (expression: Node | undefined, colourOnly = false) => {
        if (!expression || typeof expression.start !== 'number' || typeof expression.end !== 'number') return;
        const start = expression.start;
        inspectScript(`(${source.slice(start, expression.end)})`, start - 1, colourOnly);
      };
      const inspectBindingPattern = (pattern: Node | undefined): void => {
        if (!pattern) return;
        if (pattern.type === 'AssignmentPattern') {
          inspectExpression(pattern.right as Node | undefined, true);
          inspectBindingPattern(pattern.left as Node | undefined);
        } else if (pattern.type === 'ObjectPattern') {
          for (const property of (pattern.properties as Node[] ?? [])) inspectBindingPattern(property);
        } else if (pattern.type === 'ArrayPattern') {
          for (const element of (pattern.elements as (Node | null)[] ?? [])) inspectBindingPattern(element ?? undefined);
        } else if (pattern.type === 'Property') {
          // A plain key is a name, and may be a reserved word; only a computed one runs.
          if (pattern.computed) inspectExpression(pattern.key as Node | undefined, true);
          inspectBindingPattern(pattern.value as Node | undefined);
        } else if (pattern.type === 'RestElement') inspectBindingPattern(pattern.argument as Node | undefined);
      };
      if (['ExpressionTag', 'OnDirective', 'UseDirective', 'AttachTag', 'SpreadAttribute', 'RenderTag', 'EachBlock', 'AwaitBlock'].includes(node.type ?? '')) inspectExpression(node.expression);
      if (['KeyBlock', 'ClassDirective', 'TransitionDirective', 'AnimateDirective'].includes(node.type ?? '')) inspectExpression(node.expression, true);
      if (node.type === 'BindDirective' && (node.expression as Node | undefined)?.type === 'SequenceExpression') inspectExpression(node.expression, true);
      if (node.type === 'SvelteElement') inspectExpression(node.tag as Node | undefined, true);
      if (node.type === 'EachBlock') inspectBindingPattern(node.context as Node | undefined);
      if (node.type === 'AwaitBlock') for (const pattern of [node.value, node.error]) inspectBindingPattern(pattern as Node | undefined);
      // A `let:` pattern is parsed as an expression, so it is read whole.
      if (node.type === 'LetDirective') inspectExpression(node.expression as Node | undefined, true);
      if (node.type === 'SnippetBlock') for (const parameter of (node.parameters as Node[] ?? [])) inspectBindingPattern(parameter);
      if (node.type === 'IfBlock') inspectExpression(node.test as Node);
      if (node.type === 'EachBlock') inspectExpression(node.key as Node);
      if (node.type === 'ConstTag' || node.type === 'DeclarationTag') {
        const declaration = node.declaration as Node | undefined;
        if (declaration && typeof declaration.start === 'number' && typeof declaration.end === 'number') inspectScript(source.slice(declaration.start, declaration.end), declaration.start);
      }
      if ((node.type === 'Attribute' && node.name === 'style') || (node.type === 'StyleDirective' && node.name === 'color')) {
        const parts = Array.isArray(node.value) ? node.value as Node[] : [node.value as Node];
        const look = node.type === 'StyleDirective';
        if (parts.some((part) => part?.type === 'ExpressionTag' && !closed(part.expression, look)) || (node.type === 'StyleDirective' && parts.length > 1 && parts.some((part) => part?.type === 'ExpressionTag') && assembledColor(parts).open)) findings.push({ file, kind: 'unresolved', signature: `dynamic style @ ${normalize(source.slice(node.start, node.end))}` });
        const raw = source.slice(node.start, node.end);
        if (node.type === 'StyleDirective' && (weakColorPart.test(raw) || parts.some((part) => part?.type === 'ExpressionTag' && weakSvelteBranch(part.expression, true)) || (parts.length > 1 && assembledColor(parts).weak))) findings.push(withPosition({ file, kind: 'weak', signature: `style color @ ${normalize(raw)}` }, node.start!));
        if (node.type === 'Attribute' && parts.some((part) => part?.type === 'ExpressionTag' && typeof part.expression?.start === 'number' && /(?<![\w-])color\s*:[^;]*$/i.test(source.slice(node.start, part.expression.start)) && weakSvelteBranch(part.expression))) findings.push(withPosition({ file, kind: 'weak', signature: `style color @ ${normalize(raw)}` }, node.start!));
      }
      // Inspect a real element's own attributes, including literal hexes in
      // expressions that the previous scanner already reported. A component's
      // similarly named prop is not an SVG presentation attribute.
      if (node.type === 'RegularElement' && (node.name === 'text' || node.name === 'tspan')) {
        for (const attr of (node.attributes as Node[] ?? [])) {
          if (attr.type !== 'Attribute' || attr.name !== 'fill') continue;
          const raw = source.slice(attr.start, attr.end);
          if (weakFillPart.test(raw)) findings.push(withPosition({ file, kind: 'weak', signature: `fill @ ${normalize(raw)}` }, attr.start!));
        }
      }
      if (node.type === 'Attribute' && node.name === 'class') {
        const parts = Array.isArray(node.value) ? node.value as Node[] : [node.value as Node];
        const resolved = parts.filter((part) => part.type === 'ExpressionTag').map((part) => ({ part, value: resolveLocalClass(part.expression, parts.length === 1) }));
        if (resolved.some(({ part, value }) => !closed(part.expression) && !value?.usedLocal)) {
          findings.push({ file, kind: 'unresolved', signature: `dynamic class @ ${normalize(source.slice(node.start, node.end))}` });
        }
        const weak = new Map<string, number>();
        const countResolved = (variants: Variant[]) => {
          const maximum = new Map<string, number>();
          for (const { text: item, localOriginMask, emptyBoundaries } of variants) {
            const counts = new Map<string, number>();
            for (const token of item.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
              const prefix = item.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
              const touchesLocal = localOriginMask.slice(token.index, token.index + token[0].length).some(Boolean) || emptyBoundaries.some((i) => i > token.index && i < token.index + token[0].length);
              if (!prefix.split(':').includes('dark') && touchesLocal) counts.set(token[0], (counts.get(token[0]) ?? 0) + 1);
            }
            for (const [token,count] of counts) maximum.set(token, Math.max(maximum.get(token) ?? 0, count));
          }
          return maximum;
        };
        for (const { value } of resolved) if (value?.usedLocal) {
          for (const [token,count] of countResolved(value.variants)) weak.set(token, (weak.get(token) ?? 0) + count);
        }
        // Tokens can be assembled across several adjacent attribute parts.
        // Bound the cross product and fail closed if it cannot be enumerated.
        if (resolved.some(({ value }) => value)) {
          let whole: Variant[] = [{ text: '', localOriginMask: [], emptyBoundaries: [] }];
          let complete = true;
          for (const part of parts) {
            const value: Variant[] | undefined = part.type === 'Text' && typeof part.data === 'string'
              ? [{ text: part.data, localOriginMask: Array(part.data.length).fill(false), emptyBoundaries: [] }]
              : part.type === 'ExpressionTag' ? resolveLocalClass(part.expression, parts.length === 1)?.variants : undefined;
            if (!value || whole.length * value.length > 128) { complete = false; break; }
            whole = whole.flatMap((left) => value.map((right) => ({ text: left.text + right.text, localOriginMask: [...left.localOriginMask, ...right.localOriginMask], emptyBoundaries: [...left.emptyBoundaries, left.text.length, ...right.emptyBoundaries.map((i) => i + left.text.length)] })));
          }
          if (complete) {
            for (const [token,count] of countResolved(whole)) weak.set(token, Math.max(weak.get(token) ?? 0, count));
          }
          else if (!resolved.some(({ part, value }) => !closed(part.expression) && !value?.usedLocal)) {
            findings.push({ file, kind: 'unresolved', signature: `dynamic class @ ${normalize(source.slice(node.start, node.end))}` });
          }
        }
        for (const [token, count] of weak) for (let i = 0; i < count; i++) findings.push(withPosition({ file, kind: 'weak', signature: `resolved ${token} @ ${normalize(source.slice(node.start, node.end))}` }, node.start!));
        const scanValues = (value: unknown): void => {
          if (!value || typeof value !== 'object') return;
          if (Array.isArray(value)) { value.forEach(scanValues); return; }
          const part = value as Node;
          const text = part.type === 'Text' ? part.data : null;
          if (typeof text === 'string' && typeof part.start === 'number' && typeof part.end === 'number') encodedTokens(text, part.start, part.end);
          for (const [key, child] of Object.entries(part)) if (key !== 'metadata' && key !== 'loc') scanValues(child);
        };
        scanValues(node.value);
      }
      if (node.type === 'SpreadAttribute') {
        findings.push({ file, kind: 'unresolved', signature: `spread attribute @ ${normalize(source.slice(node.start, node.end))}` });
      }
      if (node.type === 'HtmlTag') {
        findings.push({ file, kind: 'unresolved', signature: `dynamic HTML @ ${normalize(source.slice(node.start, node.end))}` });
      }
      // Scripts are scanned as text above. Only markup attributes need this walk.
      for (const [key, child] of Object.entries(node)) {
        if (key !== 'metadata' && key !== 'expression' && key !== 'loc') walk(child);
      }
    };
    walk(ast.fragment);
  } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file)) {
    inspectScript(source, 0);
  }
  for (const match of partials) {
    const contained = ([start,end]: [number,number]) => start <= match.index && end >= match.index + match.length;
    if (!staticRanges.some(contained) || dynamicRanges.some(contained)) {
      findings.push({ file, kind: 'unresolved', signature: `partial text class @ ${signature(source, match.index)}` });
    }
  }
  if (svelteFragment) attachSupportEvidence(svelteFragment, source, findings, positions);
  return findings;
}

// Evidence is attached only to physical collector findings inside static
// attributes of ordinary Svelte elements. Conditional blocks, components and
// dynamic target attributes never acquire proof by source-range coincidence.
function attachSupportEvidence(fragment: unknown, source: string, findings: Finding[], positions: WeakMap<Finding, number>): void {
  type Element = Node & { attributes?: Node[]; fragment?: { nodes?: Node[] } };
  type Tag = ProvenAnchor & { node: Element; start: number; end: number; background: boolean };
  const allTags: Tag[] = [];
  const tagFor = (node: Element): Tag | null => {
    if (node.type !== 'RegularElement' || typeof node.start !== 'number' || typeof node.name !== 'string' || !Array.isArray(node.attributes)) return null;
    if (node.attributes.some((a) => a.type !== 'Attribute' || (a.value !== true && (!Array.isArray(a.value) || (a.value as Node[]).some((v) => v.type !== 'Text'))))) return null;
    let end = node.attributes.length ? node.attributes[node.attributes.length - 1].end : node.start + 1 + node.name.length;
    if (typeof end !== 'number') return null;
    while (/\s/.test(source[end] ?? '')) end++;
    if (source[end] !== '>' && !(source[end] === '/' && source[end + 1] === '>')) return null;
    end += source[end] === '/' ? 2 : 1;
    // HTML attribute names are case-insensitive, and Svelte renders CLASS and
    // Style as real attributes, so every spelling counts.
    const classAttrs = node.attributes.filter((a) => a.type === 'Attribute' && typeof a.name === 'string' && a.name.toLowerCase() === 'class');
    const value = classAttrs.map((a) => Array.isArray(a.value) ? (a.value as Node[]).map((v) => typeof v.data === 'string' ? v.data : '').join('') : '').join(' ');
    const classes = value.split(/\s+/).filter(Boolean);
    const backgrounds = classes.filter((token) => /(?:^|:)!?(?:bg-|\[background(?:-[a-z-]+)?:)/i.test(token));
    const inlineBackground = node.attributes.some((a) => {
      if (a.type !== 'Attribute' || typeof a.name !== 'string' || a.name.toLowerCase() !== 'style' || !Array.isArray(a.value)) return false;
      try {
        let found = false;
        postcss.parse((a.value as Node[]).map((part) => typeof part.data === 'string' ? part.data : '').join('')).walkDecls((decl) => {
          if (/^background(?:-|$)/i.test(decl.prop)) found = true;
        });
        return found;
      } catch { return true; } // A malformed inline style cannot prove support.
    });
    return { node, start: node.start, end, startTag: normalize(source.slice(node.start, end)), classes, background: backgrounds.length > 0 || inlineBackground, unambiguous: classAttrs.length === 1 && backgrounds.length === 1 && !inlineBackground };
  };
  // Count identical openings across the entire fragment, including branches;
  // an otherwise unprovable duplicate must still make an anchor ambiguous.
  let literalStyle = false;
  const collect = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(collect); return; }
    const node = value as Element;
    // A literal stylesheet applies to the whole document, wherever it sits.
    if (node.type === 'RegularElement' && typeof node.name === 'string' && node.name.toLowerCase() === 'style') literalStyle = true;
    const tag = tagFor(node);
    if (tag) allTags.push(tag);
    for (const [key, child] of Object.entries(node)) if (key !== 'metadata' && key !== 'loc' && key !== 'expression') collect(child);
  };
  collect(fragment);
  const counts = new Map<string, number>();
  for (const tag of allTags) counts.set(tag.startTag, (counts.get(tag.startTag) ?? 0) + 1);
  const byNode = new WeakMap<object, Tag>();
  for (const tag of allTags) byNode.set(tag.node, tag);
  for (const finding of findings) {
    const position = positions.get(finding);
    possibleAncestors.set(finding, position === undefined ? null : allTags.filter((tag) => counts.get(tag.startTag) === 1 && position >= tag.end && typeof tag.node.end === 'number' && position < tag.node.end).map((tag) => tag.startTag));
  }
  // The weak color can be inherited by descendants of the finding element.
  // Refuse backgrounds and anything whose rendered subtree is not statically
  // known; ordinary text and text expressions remain in scope.
  const safeContents = (nodes: Node[]): boolean => nodes.every((item) => {
    if (item.type === 'Text' || item.type === 'Comment' || item.type === 'ExpressionTag') return true;
    // A literal stylesheet can restyle the whole subtree and is not modelled.
    if (item.type === 'RegularElement' && typeof item.name === 'string' && item.name.toLowerCase() === 'style') return false;
    const child = byNode.get(item);
    return !!child && !child.background && safeContents(child.node.fragment?.nodes ?? []);
  });
  const walk = (nodes: Node[], ancestors: Tag[]): void => {
    for (const item of nodes) {
      const node = item as Element;
      const tag = byNode.get(node);
      if (!tag) continue;
      // A finding's location must be within a static attribute on this
      // descendant; scripts, comments and expressions cannot borrow a parent.
      for (const attr of node.attributes ?? []) {
        if (typeof attr.start !== 'number' || typeof attr.end !== 'number') continue;
        for (const finding of findings) {
          const position = positions.get(finding);
          if (position === undefined || position < attr.start || position >= attr.end) continue;
          const proven = !literalStyle && safeContents(node.fragment?.nodes ?? []) ? ancestors.filter((a, i) => counts.get(a.startTag) === 1 && ![...ancestors.slice(i + 1), tag].some((descendant) => descendant.background)).map(({ startTag, classes, unambiguous }) => ({ startTag, classes, unambiguous })) : [];
          evidence.set(finding, proven);
        }
      }
      walk(node.fragment?.nodes ?? [], [...ancestors, tag]);
    }
  };
  walk((fragment as { nodes?: Node[] }).nodes ?? [], []);
}

/** Exceptions are exact, counted, reasoned and must still match a finding. */
export function validateFindings(findings: Finding[], exceptions: Exception[]): string[] {
  const errors: string[] = [];
  const key = (x: Finding) => JSON.stringify([x.file, x.kind, x.signature]);
  const consumed = new Set<number>();
  // Anchored entries must select and reserve their one physical occurrence
  // before ordinary counts can consume any matching signatures.
  for (const exception of exceptions.filter((entry) => entry.support !== undefined)) {
    const k = key(exception);
    const support = exception.support;
    if (!exception.reason?.trim()) { errors.push(`Missing reason: ${k}`); continue; }
    if (exception.kind !== 'weak' || !exception.file.endsWith('.svelte') || exception.count !== undefined && exception.count !== 1 ||
        !support || support.theme !== 'light' || typeof support.ancestorStartTag !== 'string' || !support.ancestorStartTag ||
        support.ancestorStartTag !== normalize(support.ancestorStartTag) || typeof support.backgroundClass !== 'string' || !supportedBackgroundClasses.has(support.backgroundClass)) {
      errors.push(`Invalid support anchor: ${k}`); continue;
    }
    const matches: number[] = [];
    let unknown = false;
    findings.forEach((finding, i) => {
      if (key(finding) !== k) return;
      const possible = possibleAncestors.get(finding);
      if (possible == null) { unknown = true; return; }
      if (possible.includes(support.ancestorStartTag)) matches.push(i);
    });
    const proven = matches.length === 1 && evidence.get(findings[matches[0]])?.some((anchor) => anchor.startTag === support.ancestorStartTag && anchor.unambiguous && anchor.classes.includes(support.backgroundClass));
    if (unknown || !proven || consumed.has(matches[0])) { errors.push(`Stale, ambiguous or reused support anchor: ${k}`); continue; }
    consumed.add(matches[0]);
  }
  const remaining = new Map<string, number>();
  findings.forEach((finding, i) => { if (!consumed.has(i)) remaining.set(key(finding), (remaining.get(key(finding)) ?? 0) + 1); });
  for (const exception of exceptions.filter((entry) => entry.support === undefined)) {
    const k = key(exception);
    if (!exception.reason?.trim()) { errors.push(`Missing reason: ${k}`); continue; }
    const needed = exception.count ?? 1;
    if (!Number.isSafeInteger(needed) || needed < 1) { errors.push(`Invalid count: ${k}`); continue; }
    const count = remaining.get(k) ?? 0;
    if (count < needed) errors.push(`Stale or duplicate exception: ${k}`);
    else remaining.set(k, count - needed);
  }
  for (const [k, count] of remaining) if (count) errors.push(`Unreviewed (${count}): ${k}`);
  return errors;
}
