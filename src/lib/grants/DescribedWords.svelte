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

  // portal#3605 / #3611: a clamped block is a tab stop only while there is something to scroll, so that the words of a block that
  // overflows are never out of a keyboard user's reach (hrn:node:hadronmemory.com:specs:cor:acl:140:02, WCAG 2.1.1).
  //
  // `needsStop` means "assume the block must be reachable until it has been measured": it starts true (the server render has no
  // layout), the page then measures the block and drops the stop of one that fits. It is measured again whenever its size changes
  // (a resized column, a wrapped line), when the fonts have loaded (a late font can change the content and not the size of the
  // box, which the observer cannot see), and when the words change.
  //
  // Both directions are measured, as defence in depth: `overflow-y-auto` makes the x axis auto too, so a line that cannot break would
  // scroll sideways. With `break-words` on the block that cannot happen today (any word breaks), so only a unit test exercises it;
  // it stays so that a change to those classes cannot hide words from a keyboard user. Whole pixels are compared. A fraction of a
  // pixel of overflow hides less than a line of text, so no words, and is no reason for a stop.
  //
  // A block that has focus keeps its stop (decision, #3611): dropping the tabindex under the focus makes a browser move focus to the
  // body, and a keyboard user who was scrolling the words loses their place. The stop goes when focus leaves the block. Reach is
  // not lost either way, because a block that overflows is always a stop.
  let block = $state<HTMLElement | null>(null);
  let needsStop = $state(true);
  let focused = $state(false);
  $effect(() => {
    if (!clamp || !block) {
      // "Has focus" belongs to the block that had it. A browser does not always fire blur when that block is unclamped or removed, so
      // it is reset here, and a block that comes back is a stop only if it overflows (portal#3616).
      focused = false;
      return;
    }
    void words;
    const el = block;
    let live = true;
    const measure = () => {
      if (!live) return;
      needsStop = el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth;
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    fonts?.addEventListener?.('loadingdone', measure);
    void fonts?.ready?.then(measure);
    return () => {
      live = false;
      observer?.disconnect();
      fonts?.removeEventListener?.('loadingdone', measure);
    };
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
      tabindex={clamp && (needsStop || focused) ? 0 : undefined}
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
      aria-label={clamp ? (rowLabel ? t('grants.described.label.row', 'Described in words: {row}', { row: rowLabel }) : t('grants.described.label', 'Described in words')) : undefined}
      class="m-0 {clamp ? 'max-h-32 overflow-y-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500' : ''} whitespace-pre-wrap break-words border-l-2 border-zinc-300 pl-3 text-zinc-900 [unicode-bidi:isolate] dark:border-zinc-600 dark:text-white">{words}</blockquote>
  {/if}
  {#if explain}
    <p class="text-xs text-zinc-600 dark:text-zinc-400">
      {t('grants.described.note', 'Whoever holds this grant, not {brand}, decides whether an act fits these words. The grant adds no permission the server enforces.')}
    </p>
  {/if}
</div>
