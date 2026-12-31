<script lang="ts">
  import { questionNavHint, questionNavLabel } from '$lib/questions/nav-label';
  import type { QuestionNav } from '$lib/server/questions';

  /**
   * portal#3779 / #3784: the question nav's "k of N unanswered". Past the page the N is a floor ("N+"), and what the plus means is
   * written under the count as plain visible text. Nothing has to be hovered, focused or tapped, so a sighted keyboard reader, a
   * touch screen and a screen reader (which reads it in order, right after the count) all get it. It carries no `title`, no
   * `tabindex`, no id and no hidden twin: a hint that only appears on an action needs each of them, and each one is a way to miss it.
   */
  let { nav }: { nav: Pick<QuestionNav, 'position' | 'total' | 'more'> } = $props();
  const hint = $derived(questionNavHint(nav));
</script>

<span class="flex flex-col items-start leading-tight">
  <span data-testid="question-nav-count" class="tabular-nums text-zinc-500 dark:text-zinc-400">{questionNavLabel(nav)}</span>
  {#if hint}<span data-testid="question-nav-hint" class="text-xs text-zinc-500 dark:text-zinc-400">{hint}</span>{/if}
</span>
