# Amber text guard

`pnpm test --project node scripts/amber-guard` runs the guard and its tests. The repository test is part of the ordinary node test project, so plain `pnpm test` runs it too.

The guard scans shipped `src/` and `static/` Svelte, TypeScript, JavaScript, HTML, CSS, JSON, Markdown, SVG and YAML files, including untracked files. It excludes test/spec files, declaration files and `src/lib/test/`; source symlinks and unparseable Svelte, CSS, scripts or JSON fail the run. It reports light-mode amber-50 through amber-700 text utilities in the tested literal, conditional, assembled and state-variant forms, and the tested CSS, inline-style and script uses of the overridden amber-300 through amber-700 hex colors. The repository scan reads the five amber-300 through amber-700 hex overrides from `@theme` in `src/app.css` and fails if any is missing, duplicated, unreadable or malformed; standalone source inspection must supply the palette explicitly. Modified `@theme` blocks that override those stops and unsupported nested blocks fail closed; a plain `@theme` may contain `@keyframes`, whose nested declarations do not supply palette overrides. Keyframe step selector grammar is not validated. Other color formats and stops outside that override set are not inferred. It does not infer that text is large or that a tinted ancestor makes a color safe: such a site must have an explicit, exact exception with a reason. Dark-only utility variants are outside this light-mode check. Comments and other non-rendered strings can also be candidates.

The tested dynamic Svelte class and style expressions, attribute spreads, dynamic HTML insertion, split/assembled text class expressions, JSX class expressions and programmatic class or text-color writes are reported as unresolved when they cannot be reduced to literals. `exceptions.json` explicitly tracks the existing unresolved expressions and counts, separately from weak-color exceptions. Those entries **are not evidence that runtime colors are safe**. The test emits a count (use Vitest's verbose reporter to see it); new or changed unresolved expressions, additional occurrences, missing reasons and stale exceptions fail. Remaining class and style audits are tracked in hadron-portal#3119, #3124 and #3136.

For Svelte class attributes, the guard can resolve a uniquely declared, unreassigned file-local `const` built from string literals, concatenations or templates, and closed branches between them. It checks assembled outputs for weak amber tokens. Mutable, reassigned, shadowed, imported, caller-provided, cyclic, numeric, boolean/null and otherwise unresolved values remain findings. This resolver is intentionally conservative about shadowing and caps branch combinations; it is not whole-program execution.

A static source scan cannot prove all runtime values: an existing allowlisted expression can receive a different value from an unchanged external source, imported helper, or component prop passed from a different site. Weak literals and common partial class construction are still scanned, but an arbitrarily generated runtime string can evade the static scan. Do not treat a green run as computed-style or accessibility verification; review dynamic producers and browser behavior where they matter.

Static HTML and SVG class attributes and HTML tags in Markdown outside fenced code are parsed for decimal and hexadecimal numeric character references, including semicolonless forms. Unsupported named references and parse errors remain unresolved. Dynamic markup and entities outside these tested class attributes are not proven safe. Direct writes in the tested Svelte directive, spread, render, const and block expressions are inspected, but arbitrary helper effects and external values are not evaluated. The tested split literal class forms and conditional colour branches are checked; other dynamic constructions can remain unproven.

Direct colour writes and unresolved dynamic `style.cssText` writes in the tested `{#key}`, `class:`, transition, in, out, animate, function-binding, `svelte:element` tag and each/snippet pattern-default expressions are inspected; other class and markup writes at these sites are outside this slice. Direct writes in `{@html}` expressions are not covered by this slice; dynamic HTML remains unresolved.

Listed hex colors in Svelte `text` and `tspan` fill attributes, including expressions and component roots, are candidates; in SVG and embedded HTML SVG, literal `text` and `tspan` fills are checked. Icon fills and component props are excluded. Svelte `text` and `tspan` are checked without requiring a local SVG ancestor, including within `foreignObject`, so non-SVG elements of those names can be conservative hits. A listed hex anywhere in a Svelte fill attribute expression is a candidate even if it is only an argument or comment and not the resulting color; the guard does not evaluate that expression. Inherited fills, CSS-variable fills, runtime attribute values and external SVG references are not scanned and are not proven safe.

The portal selects its theme with the `.dark` class (see `src/app.css` and `src/routes/+layout.svelte`); an OS dark media query alone does not establish the viewer’s theme. CSS in `.css`, Svelte, HTML and SVG style blocks is parsed structurally: direct color declarations are exempted only when every selector is plainly rooted at `.dark` followed by a descendant or child combinator. Nested, global, mixed, ambiguous and media-only selectors remain candidates. This is not a computed-style guarantee. A line-anchored exception may not notice removal of a supporting background on another line. These limits are tracked in #3119 and #3137.

## Handling a failure

1. Inspect the reported file and exact signature, its render context, inherited font size and background, conditional branches, and any class producer. A hit is a candidate, not by itself proof of a defect.
2. Fix a confirmed weak text site through its own gate. If it is pre-existing and this change is test-only, track it in an issue and add a precise exception naming that issue. Do not convert an amber-background badge merely to satisfy the guard.
3. For an amber-background badge, icon, input, or other non-applicable hit, record the exact occurrence and a reviewable reason. An amber background is not proof of sufficient contrast.
4. For an unresolved dynamic expression, resolve its possible classes where practical. If it cannot be resolved, record the exact expression, count, reason, and the remaining uncertainty; do not mark it safe by assumption.
5. Keep exceptions narrow: file, kind, normalized source signature, and exact count. The check rejects an empty reason, a stale entry, a missing occurrence, or an extra occurrence. Do not regenerate or bulk-accept the baseline without reviewing the diff and the affected producers.

The focused tests exercise new weak text, reordered classes, tinted-background exceptions, unknown dynamic expressions, script-built classes, direct colors, duplicate/stale exceptions, untracked source files and symlink refusal. Red controls for the repository test are recorded in the PR.

## Ancestor support anchors

A weak-text exception can optionally record why an existing site depends on an ancestor background:

```json
{
  "file": "src/example.svelte",
  "kind": "weak",
  "signature": "text-amber-700 @ <span class=\"text-amber-700\">A</span>",
  "reason": "Existing reviewed site",
  "support": {
    "theme": "light",
    "ancestorStartTag": "<div class=\"bg-amber-50\">",
    "backgroundClass": "bg-amber-50"
  }
}
```

The collector parses the Svelte source and attaches transient occurrence evidence. The validator requires one unique whitespace-normalized static ancestor opening tag in the file, the exact unprefixed background class as a static class token, and exactly one matching weak finding on a static descendant attribute. The optional `count` is absent or 1. Two anchors cannot consume the same occurrence; unanchored exceptions keep their existing exact counted behavior. Duplicate tags, duplicate matching descendants (including unproven conditional or component descendants), stale or moved evidence, dynamic attributes, conditional/component boundaries, unsupported formats and non-light themes fail closed. Every element along the path from the fragment root must have static attributes. The finding element’s entire subtree must also be provable: nested components, conditional blocks and elements with dynamic attributes or directives are refused, while plain text and text expressions are allowed. A competing background utility or inline background on the anchor, or any background utility or inline background between that anchor and the finding or inside the finding element, also fails closed; this includes important-prefixed utilities and arbitrary `background` property classes. Attribute names are matched case-insensitively (`CLASS`, `Style`), more than one class attribute on an anchor is ambiguous, and a literal `<style>` element nested anywhere in the markup refuses every anchor in the file (the component's own top-level `<style>` block stays under the stylesheet limit below). These conservative checks do not resolve CSS cascade: backgrounds supplied by custom classes or stylesheet rules are not inspected. No existing exceptions use this field.

This records a source relationship, not computed cascade, inherited or runtime styles, opacity, theme behavior, or a contrast ratio. The supported light background classes are deliberately limited to `bg-white`, `bg-amber-50`, and `bg-amber-100`; other classes and opacity variants are refused. Palette changes and actual rendering still require human contrast assessment when recording an exception. An intact anchor is not proof of accessibility. It deliberately refuses findings whose physical source and static ancestry the collector cannot prove; do not manufacture markup to make an anchor unique.
