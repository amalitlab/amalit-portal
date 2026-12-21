<script lang="ts">
  import { onMount } from 'svelte';
  import DOMPurify from 'dompurify';
  import { renderChatMarkdown } from '$lib/markdown/chat-markdown';

  /** Free text from any participant, usually markdown written by an agent. */
  let { text }: { text: string } = $props();

  // DOMPurify needs a real DOM: emit nothing under SSR, so the {@html} sink only ever holds sanitized output.
  let isBrowser = $state(false);
  onMount(() => {
    isBrowser = true;
  });
  const html = $derived(isBrowser && text ? DOMPurify.sanitize(renderChatMarkdown(text, { breaks: true })) : '');
</script>

<div
  class="prose prose-sm max-w-none break-words text-zinc-700 dark:prose-invert dark:text-zinc-300 prose-a:text-indigo-600 dark:prose-a:text-indigo-300"
  data-testid="task-description"
>{@html html}</div>
