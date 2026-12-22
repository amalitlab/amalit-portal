<script lang="ts">
  // portal#3552 / hrn:node:hadronmemory.com:specs:cor:acl:140:07: the words are a quoted value apart from the platform's own text. They are a text node
  // in a pre-wrap block, so markup, quotes, a backslash and a line feed show as written and change nothing around them.
  import { t } from '$lib/i18n/t';
  let { words, explain = true }: { words: string; explain?: boolean } = $props();
</script>

<figure class="m-0 min-w-0 space-y-1">
  <figcaption class="text-xs font-medium text-zinc-600 dark:text-zinc-400">{t('grants.described.label', 'Described in words')}</figcaption>
  <blockquote data-testid="described-words" class="m-0 whitespace-pre-wrap break-words border-l-2 border-zinc-300 pl-3 text-zinc-900 dark:border-zinc-600 dark:text-white">{words}</blockquote>
  {#if explain}
    <p class="text-xs text-zinc-600 dark:text-zinc-400">
      {t('grants.described.note', 'The holder, not {brand}, judges whether an act fits these words. The grant adds no permission the server enforces.')}
    </p>
  {/if}
</figure>
