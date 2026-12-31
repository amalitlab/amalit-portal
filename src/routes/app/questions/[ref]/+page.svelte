<script lang="ts">
  import { enhance } from '$app/forms';
  import { BRAND } from '$lib/brand';
  import { t } from '$lib/i18n/t';
  import QuestionCard from '$lib/components/questions/QuestionCard.svelte';
  import { questionResultOf } from '$lib/questions/action-kinds';
  import type { QuestionCardView } from '$lib/questions/types';

  /**
   * portal#3765 (amalit-server#9712): the asker's own page for a question they asked, which for a private one is the only page there is:
   * the asker reads the question and not the memory it lives in. The card shows it as Private and who it was asked of. There is no
   * answer here, because the asker never answers; amend and withdraw are offered until its first answer, when the server stops them too.
   */
  let { data, form = null }: { data: { question: QuestionCardView | null; failed: boolean; impersonating: string | null }; form?: unknown } = $props();

  const question = $derived(data.question);
  const result = $derived(questionResultOf(form));
  // The asker of a private question: the one it was asked of is its only decider, so whoever is not a decider here is the asker. An
  // ordinary question, or a decider who opens this page, gets the card and no change form.
  const asker = $derived(!!question && question.private && !question.viewerIsDecider);
  const changeable = $derived(asker && question!.state === 'OPEN' && !question!.answered && !question!.impersonating);
  const settled = $derived(asker && question!.answered && !question!.impersonating);
  const askedOf = $derived(question?.effectiveAssignee ?? question?.assignee ?? null);
  const askedOfName = $derived(askedOf ? (askedOf.name ?? askedOf.handle ?? '') : '');
  const field = 'pointer-coarse:min-h-11 focus-visible:ring-2 focus-visible:ring-sky-500 w-full rounded border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900';
  const btn = 'pointer-coarse:min-h-11 focus-visible:ring-2 focus-visible:ring-sky-500 rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800';
</script>

<svelte:head><title>{question ? question.title : t('question.page.head', 'Question')} · {BRAND}</title></svelte:head>

<div class="space-y-4">
  {#if data.failed || !question}
    <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {t('question.page.load-failed', 'Couldn’t load this question. Reload to try again.')}
    </div>
  {:else}
    <h1 class="break-words text-xl font-bold text-zinc-900 dark:text-white">{question.title}</h1>

    <p class="text-sm text-zinc-600 dark:text-zinc-400"><a href="/app/questions" class="text-indigo-600 hover:underline dark:text-indigo-300">{t('question.page.back', 'Waiting on me')}</a></p>
    {#if asker && askedOfName}
      <p data-testid="question-private-note" class="text-sm text-zinc-600 dark:text-zinc-400">{t('question.page.private-note', 'Only you and {name} can read this question.', { name: askedOfName })}</p>
    {/if}

    <QuestionCard {question} canAct={false} {asker} {result} actionRef={question.id} />

    {#if changeable}
      <details data-testid="question-amend" class="rounded-lg border border-zinc-200 p-3 sm:p-4 dark:border-zinc-800">
        <summary class="cursor-pointer text-sm font-semibold text-zinc-900 dark:text-zinc-100 pointer-coarse:min-h-11 pointer-coarse:flex pointer-coarse:items-center">{t('question.amend.summary', 'Change this question')}</summary>
        <form method="POST" action="?/amendQuestion" use:enhance class="mt-2 flex flex-col gap-2">
          <input type="hidden" name="ref" value={question.id} />
          <input type="hidden" name="revision" value={question.revSeq} />
          <label class="text-xs font-medium" for="question-amend-title">{t('question.amend.title', 'Question')}</label>
          <input id="question-amend-title" name="title" type="text" maxlength="300" value={question.title} class={field} />
          <label class="text-xs font-medium" for="question-amend-background">{t('question.amend.background', 'Details')}</label>
          <textarea id="question-amend-background" name="background" rows="4" class={field}>{question.background ?? ''}</textarea>
          <label class="text-xs font-medium" for="question-amend-reason">{t('question.amend.reason', 'Reason')}</label>
          <input id="question-amend-reason" name="reason" type="text" required class={field} />
          <div><button type="submit" class={btn}>{t('question.amend.submit', 'Save')}</button></div>
        </form>
      </details>
    {:else if settled}
      <p data-testid="question-settled" class="text-sm text-zinc-600 dark:text-zinc-400">{t('question.amend.settled', 'It has been answered, so it can no longer be changed or withdrawn.')}</p>
    {/if}
  {/if}
</div>
