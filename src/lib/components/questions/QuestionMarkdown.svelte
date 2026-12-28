<!--
  A question's explanations (background, why now, an option's why choose, why not and risks, a recommendation's reason,
  the reason for no recommendation) as markdown (portal#3712). Written by an agent, read by the person who answers
  on it, so nothing the author typed may be hidden: raw HTML, an HTML comment, an image and an unused link definition
  show as the text written (`showHidden`), which `TaskDescription` does not do. Not for the title, an option's label or
  an answer: those stay as typed. The caller's wrapper sets the size and colour; this box inherits both.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import DOMPurify from 'dompurify';
  import { renderChatMarkdown } from '$lib/markdown/chat-markdown';

  let { text }: { text: string } = $props();

  // DOMPurify needs a real DOM, so the {@html} sink is reached only after mount and only ever holds sanitized output.
  // Before that (SSR, hydration, no JavaScript) the text shows as escaped plain text with its line breaks, as the card
  // showed it before: a `$state` set in `onMount`, not `browser`, so hydration sees what SSR sent.
  let isBrowser = $state(false);
  onMount(() => {
    isBrowser = true;
  });

  // Formatting only. The renderer already turned any HTML into text, so this is the second wall, not the first: no
  // images, no style or class, no forms, and only web, mail and portal links.
  const ALLOWED_TAGS = [
    'a', 'b', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol',
    'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
  ];
  const ALLOWED_ATTR = ['href', 'title', 'colspan', 'rowspan'];
  const ALLOWED_URI_REGEXP = /^(?:https?:|mailto:|\/(?![\/\\])|#)/i;
  const ADD_URI_SAFE_ATTR = ['colspan', 'rowspan'];
  // The card's own headings sit at h3, so an explanation's headings start below them (h1 becomes h4, the rest h6).
  const demoteHeadings = (root: ParentNode) => {
    for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      const level = Math.min(6, Number(heading.tagName.slice(1)) + 3);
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
      const clean = DOMPurify.sanitize(renderChatMarkdown(source, { breaks: true, showHidden: true }), {
        ALLOWED_TAGS,
        ALLOWED_ATTR,
        ALLOWED_URI_REGEXP,
        ADD_URI_SAFE_ATTR,
        RETURN_DOM_FRAGMENT: true,
      });
      demoteHeadings(clean);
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
  class="authored-html prose prose-sm max-w-none break-words [overflow-wrap:anywhere] [color:inherit] [font-size:inherit] dark:prose-invert prose-a:text-indigo-600 dark:prose-a:text-indigo-300 prose-pre:overflow-x-auto prose-pre:select-text prose-h4:font-semibold prose-h5:font-semibold prose-h6:font-semibold [&_a:not([href])]:text-inherit [&_a:not([href])]:no-underline"
  data-testid="question-markdown"
>{#if isBrowser}{@html html}{:else}<span class="whitespace-pre-line">{text}</span>{/if}</div>
