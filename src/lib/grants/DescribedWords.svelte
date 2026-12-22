<script lang="ts">
  // portal#3552 / hrn:node:hadronmemory.com:specs:cor:acl:140:07: the words are a quoted value apart from the platform's own text.
  // They are a text node in a pre-wrap block, so markup, quotes, a backslash and a line feed show as written and change nothing
  // around them; dir="auto" and an isolated bidi context keep a direction-changing character from reordering the text beside them.
  import { t } from '$lib/i18n/t';
  let {
    words,
    caption = true,
    explain = true,
    clamp = false,
    rowLabel,
  }: { words: string | null; caption?: boolean; explain?: boolean; clamp?: boolean; rowLabel?: string } = $props();

  // portal#3605: a clamped block is a tab stop only while there is something to scroll. It starts as one (the server render has
  // no layout), so the words of a block that overflows are never out of a keyboard user's reach; the page then measures it and
  // drops the stop of a short block, and measures again whenever its size changes (a resized column, a wrapped line).
  let block = $state<HTMLElement | null>(null);
  let overflows = $state(true);
  $effect(() => {
    if (!clamp || !block) return;
    void words;
    const el = block;
    const measure = () => { overflows = el.scrollHeight > el.clientHeight; };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });
</script>

<div class="m-0 min-w-0 space-y-1">
  {#if caption}
    <div class="text-xs font-medium text-zinc-600 dark:text-zinc-400">{t('grants.described.label', 'Described in words')}</div>
  {/if}
  {#if words === null}
    <p data-testid="described-words-unavailable" class="text-zinc-700 dark:text-zinc-300">{t('grants.described.unavailable', 'The words of this grant are unavailable.')}</p>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex: a clamped block that overflows is a scroll area, and a keyboard user must be able to reach the rest of the words (portal#3590, WCAG 2.1.1) -->
    <blockquote
      bind:this={block}
      data-testid="described-words"
      dir="auto"
      tabindex={clamp && overflows ? 0 : undefined}
      aria-label={clamp ? (rowLabel ? t('grants.described.label.row', 'Described in words: {row}', { row: rowLabel }) : t('grants.described.label', 'Described in words')) : undefined}
      class="m-0 {clamp ? 'max-h-32 overflow-y-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500' : ''} whitespace-pre-wrap break-words border-l-2 border-zinc-300 pl-3 text-zinc-900 [unicode-bidi:isolate] dark:border-zinc-600 dark:text-white">{words}</blockquote>
  {/if}
  {#if explain}
    <p class="text-xs text-zinc-600 dark:text-zinc-400">
      {t('grants.described.note', 'Whoever holds this grant, not {brand}, decides whether an act fits these words. The grant adds no permission the server enforces.')}
    </p>
  {/if}
</div>
