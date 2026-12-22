<script lang="ts">
  import { onMount } from 'svelte';
  import DOMPurify from 'dompurify';
  import { renderChatMarkdown } from '$lib/markdown/chat-markdown';

  /** Free text from any participant, usually markdown written by an agent. */
  let { text }: { text: string } = $props();

  // DOMPurify needs a real DOM, so the {@html} sink is reached only after mount and only ever holds sanitized output.
  // Before that (SSR, hydration, no JavaScript) the description shows as escaped plain text, so a reader has the words
  // at once and nothing shifts but the markdown's own spacing. This is `$state` set in `onMount`, not `browser` from
  // `$app/environment`: `browser` is already true while the client hydrates, so its first render would take the
  // markdown branch where SSR sent the plain text, a hydration mismatch; and `$app/*` has no implementation in the
  // component tests, which mount this for real.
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
  // The page already has its own h1 (the task) and h2 (the sections), so a description's headings start two levels down
  // (the task page test pins that order). h4 to h6 all end as h6; no attribute is allowed on a heading, so none is copied.
  const demoteHeadings = (root: ParentNode) => {
    for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      const level = Math.min(6, Number(heading.tagName.slice(1)) + 2);
      if (`h${level}` === heading.tagName.toLowerCase()) continue;
      const demoted = document.createElement(`h${level}`);
      demoted.append(...heading.childNodes);
      heading.replaceWith(demoted);
    }
  };
  const openLinksInANewTab = (node: Element) => {
    if (node.nodeName.toLowerCase() !== 'a' || !node.hasAttribute('href')) return;
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  };

  function render(source: string): string {
    DOMPurify.addHook('afterSanitizeAttributes', openLinksInANewTab);
    try {
      // A fragment, not a string, so the headings are renamed on the sanitized nodes and not on a reparse of text.
      const clean = DOMPurify.sanitize(renderChatMarkdown(source, { breaks: true }), {
        ALLOWED_TAGS,
        ALLOWED_ATTR,
        ALLOWED_URI_REGEXP,
        ADD_URI_SAFE_ATTR,
        RETURN_DOM_FRAGMENT: true,
      });
      demoteHeadings(clean);
      // The string is parsed again by {@html}, as DOMPurify's own string result would be: nothing new is trusted here.
      const box = document.createElement('div');
      box.append(clean);
      return box.innerHTML;
    } finally {
      DOMPurify.removeHook('afterSanitizeAttributes', openLinksInANewTab);
    }
  }
  const html = $derived(isBrowser && text ? render(text) : '');
</script>

<div
  class="authored-html prose prose-sm max-w-none break-words text-zinc-700 dark:prose-invert dark:text-zinc-300 prose-a:text-indigo-600 dark:prose-a:text-indigo-300 prose-h5:font-semibold prose-h6:font-semibold [&_a:not([href])]:text-inherit [&_a:not([href])]:no-underline"
  data-testid="task-description"
>{#if isBrowser}{@html html}{:else}<span class="whitespace-pre-wrap">{text}</span>{/if}</div>
