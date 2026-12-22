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
  // A task description comes from any participant, agents included. Markdown formatting only: no images
  // (a remote src is a tracking beacon), no style/class (they can restyle or cover the portal), no forms,
  // and only web, mail and portal links.
  const ALLOWED_TAGS = [
    'a', 'b', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol',
    'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
  ];
  const ALLOWED_ATTR = ['href', 'title', 'colspan', 'rowspan'];
  const ALLOWED_URI_REGEXP = /^(?:https?:|mailto:|\/(?![\/\\])|#)/i;
  // Span counts are numbers, not URLs: without this the URI check above would strip them from every cell.
  const ADD_URI_SAFE_ATTR = ['colspan', 'rowspan'];
  const openLinksInANewTab = (node: Element) => {
    if (node.nodeName.toLowerCase() !== 'a' || !node.hasAttribute('href')) return;
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  };

  function render(source: string): string {
    DOMPurify.addHook('afterSanitizeAttributes', openLinksInANewTab);
    try {
      return DOMPurify.sanitize(renderChatMarkdown(source, { breaks: true }), { ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP, ADD_URI_SAFE_ATTR });
    } finally {
      DOMPurify.removeHook('afterSanitizeAttributes', openLinksInANewTab);
    }
  }
  const html = $derived(isBrowser && text ? render(text) : '');
</script>

<div
  class="authored-html prose prose-sm max-w-none break-words text-zinc-700 dark:prose-invert dark:text-zinc-300 prose-a:text-indigo-600 dark:prose-a:text-indigo-300"
  data-testid="task-description"
>{@html html}</div>
