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
  }: { words: string | null; caption?: boolean; explain?: boolean; clamp?: boolean } = $props();
</script>

<div class="m-0 min-w-0 space-y-1">
  {#if caption}
    <div class="text-xs font-medium text-zinc-600 dark:text-zinc-400">{t('grants.described.label', 'Described in words')}</div>
  {/if}
  {#if words === null}
    <p data-testid="described-words-unavailable" class="text-zinc-700 dark:text-zinc-300">{t('grants.described.unavailable', 'The words of this grant are unavailable.')}</p>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex: a clamped block is a scroll area, and a keyboard user must be able to reach the rest of the words (portal#3590, WCAG 2.1.1) -->
    <blockquote
      data-testid="described-words"
      dir="auto"
      tabindex={clamp ? 0 : undefined}
      aria-label={clamp ? t('grants.described.label', 'Described in words') : undefined}
      class="m-0 {clamp ? 'max-h-32 overflow-y-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500' : ''} whitespace-pre-wrap break-words border-l-2 border-zinc-300 pl-3 text-zinc-900 [unicode-bidi:isolate] dark:border-zinc-600 dark:text-white">{words}</blockquote>
  {/if}
  {#if explain}
    <p class="text-xs text-zinc-600 dark:text-zinc-400">
      {t('grants.described.note', 'Whoever holds this grant, not {brand}, decides whether an act fits these words. The grant adds no permission the server enforces.')}
    </p>
  {/if}
</div>
