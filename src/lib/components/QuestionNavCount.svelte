<script lang="ts">
  import { questionNavHint, questionNavLabel } from '$lib/questions/nav-label';
  import type { QuestionNav } from '$lib/server/questions';

  /**
   * portal#3779: the question nav's "k of N unanswered". Past the page the N is a floor ("N+"), and what the plus means is
   * said where a keyboard, a touch screen and a screen reader reach it: the label takes focus and is described by a visually
   * hidden text, not only by a `title`, which none of them reads.
   */
  let { nav }: { nav: Pick<QuestionNav, 'position' | 'total' | 'more'> } = $props();
  const hint = $derived(questionNavHint(nav));
  const hintId = `question-nav-hint-${Math.random().toString(36).slice(2, 9)}`;
</script>

<span
  data-testid="question-nav-count"
  class="tabular-nums text-zinc-500 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-zinc-400"
  tabindex={hint ? 0 : undefined}
  aria-describedby={hint ? hintId : undefined}
  title={hint}
>{questionNavLabel(nav)}</span>{#if hint}<span id={hintId} class="sr-only">{hint}</span>{/if}
