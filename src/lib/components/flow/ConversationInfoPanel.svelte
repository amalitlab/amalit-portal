<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { Infer, SuperValidated } from 'sveltekit-superforms';
  import { superForm } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import ConditionBuilder from '$lib/edge-conditions/ConditionBuilder.svelte';
  import type { UiCondition } from '$lib/edge-conditions/types';
  import { addStageSchema } from '$lib/flow/conversation-add-stage-form';
  import { conditionJsonFor, seedConditionState } from '$lib/flow/edge-editing';
  import { ENTRY_CONDITION_SCOPES, conversationEntryConditionSchema } from '$lib/flow/conversation-entry-condition-form';
  import { conversationGoalsSchema } from '$lib/flow/conversation-goals-form';
  import { t } from '$lib/i18n/t';
  import { createStartPostFocus } from './startPostFocus';
  import { postFailureOnError, postFailureText, unconfirmedPostText, type MessageSink } from '$lib/forms/post-failure';

  type AddStageForm = Infer<typeof addStageSchema, 'zod4'>;
  type ConversationGoalsForm = Infer<typeof conversationGoalsSchema, 'zod4'>;
  type ConversationEntryConditionForm = Infer<typeof conversationEntryConditionSchema, 'zod4'>;

  // Conversation side panel for the conversation canvas: goals & signals
  // (the routing surface) and the ordered stage list with add-stage. The
  // page keys this component by conversation id, so editors seed at init.
  let {
    conversation,
    goalsForm,
    goalsSaved,
    goalsError,
    addStageForm,
    addStageSaved,
    addStageError,
    startConditionForm,
    startConditionSaved,
    startConditionError,
    publishState,
    onClose,
    onSelectNode,
  }: {
    conversation: {
      id: string;
      loc: string;
      label: string;
      isSetup: boolean;
      isFallback: boolean;
      entryCondition: unknown;
      goalDescriptions: string[];
      goalSignals: string[];
      stages: Array<{ id: string; loc: string; label: string }>;
    };
    goalsForm: SuperValidated<ConversationGoalsForm, App.Superforms.Message, ConversationGoalsForm>;
    goalsSaved: string | null;
    goalsError: string | null;
    addStageForm: SuperValidated<AddStageForm, App.Superforms.Message, AddStageForm>;
    addStageSaved: string | null;
    addStageError: string | null;
    startConditionForm: SuperValidated<ConversationEntryConditionForm, App.Superforms.Message, ConversationEntryConditionForm>;
    startConditionSaved: string | null;
    startConditionError: string | null;
    /** Whether the Agent has a published version: 'yes', 'no', or 'unknown' (not loaded). */
    publishState: 'yes' | 'no' | 'unknown';
    onClose: () => void;
    onSelectNode: (nodeId: string) => void;
  } = $props();

  const inputClass =
    'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-400';

  const initialGoalsForm = untrack(() => goalsForm);
  const {
    form: goalsData,
    errors: goalsErrors,
    submitting: goalsSubmitting,
    enhance: goalsEnhance,
    message: goalsMessage,
  } = superForm<ConversationGoalsForm, App.Superforms.Message, ConversationGoalsForm>(
    initialGoalsForm,
    {
      // portal#2751: the POST may have gone through, so say it is unconfirmed.
      onError: postFailureOnError((): MessageSink => goalsMessage, postFailureText({ kind: 'change', what: t('form.conversation-goals.unconfirmed', 'the goals were saved') })),
      validators: zod4Client(conversationGoalsSchema),
      validationMethod: 'oninput',
      scrollToError: 'smooth',
      autoFocusOnError: 'detect',
      clearOnSubmit: 'none',
    },
  );
  const identityError = $derived(
    $goalsErrors.systemMemoryId?.[0] ?? $goalsErrors.convLoc?.[0] ?? null,
  );
  // Start section. The condition builder seeds once per conversation (the page
  // keys this panel by conversation id); a stored condition the builder cannot
  // represent is shown read-only and written back unchanged.
  const startUnconfirmedOnError = postFailureOnError((): MessageSink => startMessage, postFailureText({ kind: 'change', what: t('form.conversation-start-condition.unconfirmed', 'the start condition was saved') }));
  const seededStart = untrack(() => seedConditionState(conversation.entryCondition));
  let startCondition = $state<UiCondition>(seededStart.ui);
  // portal#3433, #3449, #3471: where focus belongs once the start post is over; every exit path ends it.
  const startPost = createStartPostFocus();
  let saveButton = $state<HTMLButtonElement | null>(null);
  // portal#3497: kit's applyAction runs after onError returns, so focus can only be handed back once it has finished.
  // It moves focus only when nothing else holds it, and never after the panel is gone.
  let restoreFocusTimer: ReturnType<typeof setTimeout> | null = null;
  function restoreFocusAfterApply(post: ReturnType<typeof startPost.end>) {
    const target = post?.focus;
    if (!target) return;
    if (restoreFocusTimer !== null) clearTimeout(restoreFocusTimer);
    restoreFocusTimer = setTimeout(() => {
      restoreFocusTimer = null;
      const held = document.activeElement;
      if ((!held || held === document.body) && target.isConnected) target.focus({ preventScroll: true });
    }, 0);
  }
  onDestroy(() => {
    if (restoreFocusTimer !== null) clearTimeout(restoreFocusTimer);
  });
  let startConditionUnrepresentable = $state<string | null>(seededStart.error);
  const initialStartForm = untrack(() => startConditionForm);
  const {
    form: startData,
    errors: startErrors,
    submitting: startSubmitting,
    enhance: startEnhance,
    message: startMessage,
  } = superForm<ConversationEntryConditionForm, App.Superforms.Message, ConversationEntryConditionForm>(
    initialStartForm,
    {
      id: 'conversationEntryCondition',
      // portal#2751: the POST may have gone through, so say it is unconfirmed.
      onError: (event) => {
        // portal#3497: superforms runs kit's applyAction after this, which drops focus to <body>; hand it back once that is done.
        restoreFocusAfterApply(startPost.end());
        return startUnconfirmedOnError(event);
      },
      validators: zod4Client(conversationEntryConditionSchema),
      validationMethod: 'oninput',
      scrollToError: 'smooth',
      autoFocusOnError: 'detect',
      clearOnSubmit: 'none',
      onResult({ result }) {
        // A confirmed Clear drops the armed condition from the builder too, so
        // a following Save cannot write back what the user just cleared.
        const posted = (result as { data?: { form?: { data?: { intent?: string } } } }).data?.form?.data?.intent;
        // A result that never reaches onUpdated (an error, a redirect) still ends the post.
        // So does a success or failure that carries no superforms form: onUpdated has nothing to be called with.
        const answered = (result.type === 'success' || result.type === 'failure') && (result as { data?: { form?: unknown } }).data?.form != null;
        // portal#3497: the unanswered ones (an error among them) are followed by kit's applyAction, which drops focus to <body>.
        // A redirect navigates away: nothing here is to be focused after it.
        if (!answered) {
          const post = startPost.end();
          if (result.type !== 'redirect') restoreFocusAfterApply(post);
        }
        if (result.type === 'success' && posted === 'clear') {
          startCondition = seedConditionState(null).ui;
          startConditionUnrepresentable = null;
        }
      },
      // The server echoes the posted condition back into the form after the
      // result; put the builder's value over it so the hidden field never
      // re-arms a cleared condition.
      // portal#3433: kit's applyAction drops focus to <body> once the result is
      // applied, and a confirmed Clear unmounts the button that held it. Note
      // whether focus was in the form, and hand it to Save afterwards.
      onSubmit({ formElement, submitter }) {
        // A hand-back still waiting from an earlier post is stale once the reader presses again.
        if (restoreFocusTimer !== null) { clearTimeout(restoreFocusTimer); restoreFocusTimer = null; }
        startPost.begin(formElement, submitter, document.activeElement);
      },
      onUpdated({ form }) {
        // Kit's reset has already put focus on body, so give it back to where the
        // reader had it: noteFocus below follows them during the post. Clear is
        // gone once the condition is, so Save stands in for it.
        const post = startPost.end();
        if (post) {
          const { focus: back, focusInForm: wasInForm, intent } = post;
          // A confirmed Clear removes the button; a refused one leaves it, and focus stays on it.
          // What counts is what was submitted, not which button holds focus now.
          const cleared = intent === 'clear' && form.message?.type === 'success';
          if (back?.isConnected && !(cleared && back.dataset.startIntent === 'clear')) back.focus({ preventScroll: true });
          // Save stands in only for a control that was inside the start form; one that lived elsewhere is gone with its page.
          // A confirmed Clear with no recorded focus (Safari and Firefox on macOS do not focus a button on click) goes there too.
          else if ((back && wasInForm) || (cleared && !back)) saveButton?.focus({ preventScroll: true });
        }
        startData.update((current) => (
          current.condition === startConditionJson ? current : { ...current, condition: startConditionJson }
        ), { taint: false });
      },
    },
  );
  const startConditionJson = $derived(
    conditionJsonFor(startConditionUnrepresentable, conversation.entryCondition, startCondition),
  );
  $effect(() => {
    startData.update((current) => (
      current.condition === startConditionJson ? current : { ...current, condition: startConditionJson }
    ), { taint: false });
  });
  const startConditionFieldError = $derived($startErrors.condition?.[0] ?? null);

  const initialAddStageForm = untrack(() => addStageForm);
  const {
    form: addStageData,
    errors: addStageErrors,
    submitting: addStageSubmitting,
    enhance: addStageEnhance,
    message: addStageMessage,
  } = superForm<AddStageForm, App.Superforms.Message, AddStageForm>(
    initialAddStageForm,
    {
      // portal#2751: the POST may have gone through, so say it is unconfirmed.
      onError: postFailureOnError((): MessageSink => addStageMessage, postFailureText({ kind: 'create', what: t('form.conversation-add-stage.unconfirmed', 'the stage'), checkIn: t('form.conversation-add-stage.unconfirmed.check', 'the stages on this canvas') })),
      validators: zod4Client(addStageSchema),
      validationMethod: 'oninput',
      scrollToError: 'smooth',
      autoFocusOnError: 'detect',
      clearOnSubmit: 'none',
      resetForm: true,
    },
  );
  const addStageIdentityError = $derived(
    $addStageErrors.systemMemoryId?.[0] ?? $addStageErrors.conversationLoc?.[0] ?? null,
  );
  const goalsUnconfirmed = $derived(unconfirmedPostText($goalsMessage));
  const startUnconfirmed = $derived(unconfirmedPostText($startMessage));
  const addStageUnconfirmed = $derived(unconfirmedPostText($addStageMessage));
</script>

<!-- portal#3433: a reader who focuses something else while a start post is in flight keeps their place. -->
<svelte:document onfocusin={(e) => startPost.noteFocus(e.target)} />

<aside
  class="flex w-full shrink-0 flex-col overflow-y-auto rounded-xl border border-zinc-200 bg-white p-4 max-lg:max-h-[50%] lg:h-full lg:w-96 dark:border-zinc-800 dark:bg-zinc-900"
  aria-label={t('conversation.infoPanel.title', 'Edit conversation')}
>
  <div class="mb-3 flex items-start justify-between gap-2">
    <div class="min-w-0">
      <h3 class="text-sm font-semibold text-zinc-900 dark:text-white">{conversation.label}</h3>
      <p class="truncate font-mono text-[10px] text-zinc-400">{conversation.loc}</p>
      <div class="mt-1 flex gap-1">
        {#if conversation.isSetup}
          <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
            {t('conversation.card.setup', 'setup')}
          </span>
        {/if}
        {#if conversation.isFallback}
          <span class="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
            {t('conversation.card.fallback', 'fallback')}
          </span>
        {/if}
      </div>
    </div>
    <button
      type="button"
      onclick={onClose}
      aria-label={t('conversation.panel.close', 'Close panel')}
      class="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
    >
      ✕
    </button>
  </div>

  <!-- Setup and fallback have no goals form below, so no rule to separate it from (#3434). -->
  <section class="mb-4 space-y-3 {conversation.isSetup || conversation.isFallback ? '' : 'border-b border-zinc-200 pb-4 dark:border-zinc-800'}" aria-labelledby="convStartHeading">
      <h4 id="convStartHeading" class="text-xs font-semibold text-zinc-900 dark:text-white">
        {t('conversation.infoPanel.start', 'Start')}
      </h4>

      <!-- The last sentence says what happens when nothing holds, once: about this
           conversation when it is setup or fallback and has a condition (without one
           it always holds, so that path never opens it). -->
      <p class="text-xs text-zinc-600 dark:text-zinc-400" data-testid="start-rule">
        {t('conversation.infoPanel.start.rule', 'A new chat opens in the conversation whose condition holds. If several hold, the first by URN opens, compared character by character, so chat-10 comes before chat-2. A conversation with no condition always counts.')}
        {#if conversation.isSetup && conversation.entryCondition != null}
          {t('conversation.infoPanel.start.noneHolds.setup', "If no conversation's condition holds, a new chat opens here anyway.")}
        {:else if conversation.isFallback && conversation.entryCondition != null}
          {t('conversation.infoPanel.start.noneHolds.fallback', "If no conversation's condition holds, the setup conversation opens. This one opens only if there is no setup conversation.")}
        {:else}
          {t('conversation.infoPanel.start.noneHolds', 'If none holds, the setup conversation opens. The fallback opens that way only when there is no setup conversation.')}
        {/if}
      </p>

      <form method="POST" action="?/updateEntryCondition" use:startEnhance class="space-y-2" novalidate>
        <input type="hidden" name="systemMemoryId" value={$startData.systemMemoryId} />
        <input type="hidden" name="convLoc" value={$startData.convLoc} />
        <input type="hidden" name="condition" value={$startData.condition} />
        <span class="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {t('conversation.infoPanel.start.when', 'Starts a chat when:')}
        </span>
        {#if startConditionUnrepresentable}
          <div class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
            {t(
              'conversation.infoPanel.start.unrepresentable',
              "This condition uses an expression the visual builder can't edit. It's shown read-only and will be preserved unchanged when you save.",
            )}
          </div>
          <pre class="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-2 font-mono text-[10px] text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">{JSON.stringify(conversation.entryCondition, null, 2)}</pre>
        {:else}
          <ConditionBuilder
            bind:value={startCondition}
            allowedScopes={ENTRY_CONDITION_SCOPES}
            emptyLabel={t('conversation.infoPanel.start.always', 'No condition: this conversation always counts')}
          />
        {/if}
        {#if startConditionFieldError || startConditionError}
          <div
            role="alert"
            class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
          >
            {startConditionError ?? startConditionFieldError}
          </div>
        {/if}
        <LiveRegion>
          {#if startConditionSaved}
            <div
              class="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
            >
              {startConditionSaved}
            </div>
          {/if}
        </LiveRegion>
        <div class="flex items-center gap-3">
          <button
            type="submit"
            name="intent"
            value="save"
            bind:this={saveButton}
            aria-disabled={$startSubmitting ? 'true' : undefined}
            onclick={(e) => { if ($startSubmitting) e.preventDefault(); }}
            class="min-h-11 rounded-lg px-3 text-xs font-semibold text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            style="background: #fb8500;"
          >
            {$startSubmitting ? t('conversation.infoPanel.start.saving', 'Saving...') : t('conversation.infoPanel.start.save', 'Save')}
          </button>
          {#if conversation.entryCondition != null}
            <button
              type="submit"
              name="intent"
              value="clear"
              data-start-intent="clear"
              aria-disabled={$startSubmitting ? 'true' : undefined}
              onclick={(e) => { if ($startSubmitting) e.preventDefault(); }}
              class="min-h-11 rounded-lg px-2 text-xs text-zinc-600 not-aria-disabled:hover:bg-zinc-100 not-aria-disabled:hover:underline not-aria-disabled:active:bg-zinc-200 dark:text-zinc-400 dark:not-aria-disabled:hover:bg-zinc-800 dark:not-aria-disabled:active:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            >
              {t('conversation.infoPanel.start.clear', 'Clear')}
            </button>
          {/if}
        </div>
        <!-- B5: only what holds in every case. A flat "after you publish" is false
             for an Agent with no published version, so that case shows no note,
             and an unknown state says it conditionally. -->
        {#if publishState === 'yes'}
          <p class="text-[10px] text-zinc-500 dark:text-zinc-400">
            {t('conversation.infoPanel.start.publishNote', 'New chats keep using the published version until you publish again.')}
          </p>
        {:else if publishState === 'unknown'}
          <p class="text-[10px] text-zinc-500 dark:text-zinc-400">
            {t('conversation.infoPanel.start.publishNoteIfAny', 'If this Agent has a published version, new chats keep using it until you publish again.')}
          </p>
        {/if}
        {#if startUnconfirmed}
          <div role="alert" class="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
            {startUnconfirmed}
          </div>
        {/if}
      </form>
  </section>

  {#if !conversation.isSetup && !conversation.isFallback}
    <form method="POST" action="?/updateGoals" use:goalsEnhance class="space-y-2" novalidate>
      <input type="hidden" name="systemMemoryId" value={$goalsData.systemMemoryId} />
      <input type="hidden" name="convLoc" value={$goalsData.convLoc} />
      {#if goalsError || identityError}
        <div
          role="alert"
          class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {goalsError ?? identityError}
        </div>
      {/if}
      <LiveRegion>
        {#if goalsSaved}
          <div
            class="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
          >
            {goalsSaved}
          </div>
        {/if}
      </LiveRegion>
      <div>
        <label for="convGoals" class="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {t('conversation.infoPanel.goals', 'Goal descriptions (one per line)')}
        </label>
        <textarea
          id="convGoals"
          name="goalDescriptionsText"
          bind:value={$goalsData.goalDescriptionsText}
          rows="3"
          placeholder={t(
            'conversation.infoPanel.goals.placeholder',
            'Help the user find a mentor\nAnswer questions about mentorship',
          )}
          class="{inputClass} mt-1 text-xs"
        ></textarea>
        <p class="text-[10px] text-zinc-400">
          {t(
            'conversation.infoPanel.goals.hint',
            'Describe when this conversation is the right fit. Multiple phrasings improve routing.',
          )}
        </p>
      </div>
      <div>
        <label for="convSignals" class="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {t('conversation.infoPanel.signals', 'Goal signals (one per line)')}
        </label>
        <textarea
          id="convSignals"
          name="goalSignalsText"
          bind:value={$goalsData.goalSignalsText}
          rows="3"
          placeholder={t(
            'conversation.infoPanel.signals.placeholder',
            'I need a mentor\nFind someone to help me',
          )}
          class="{inputClass} mt-1 text-xs"
        ></textarea>
        <p class="text-[10px] text-zinc-400">
          {t(
            'conversation.infoPanel.signals.hint',
            'Example user statements that should route here. This list grows from real usage.',
          )}
        </p>
      </div>
      <button
        type="submit"
        disabled={$goalsSubmitting}
        class="min-h-11 rounded-lg px-3 text-xs font-semibold text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-50"
        style="background: #fb8500;"
      >
        {$goalsSubmitting
          ? t('conversation.infoPanel.goals.saving', 'Saving...')
          : t('conversation.infoPanel.goals.save', 'Save goals')}
      </button>
      {#if goalsUnconfirmed}
        <div role="alert" class="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {goalsUnconfirmed}
        </div>
      {/if}
    </form>
  {/if}

  <div class="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
    <h4 class="text-xs font-semibold text-zinc-900 dark:text-white">
      {t('conversation.infoPanel.stages', 'Stages (in order)')}
    </h4>
    {#if conversation.stages.length === 0}
      <p class="mt-1 text-xs text-zinc-400">
        {t('conversation.infoPanel.stages.none', 'No stages yet.')}
      </p>
    {:else}
      <ol class="mt-2 space-y-1.5">
        {#each conversation.stages as stage, i (stage.id)}
          <li>
            <button
              type="button"
              onclick={() => onSelectNode(stage.id)}
              class="w-full rounded-lg border border-zinc-200 px-2 py-1.5 text-left text-xs hover:border-indigo-300 dark:border-zinc-800 dark:hover:border-indigo-700"
            >
              <span class="font-mono text-zinc-400">{i + 1}.</span>
              <span class="font-medium text-zinc-800 dark:text-zinc-100">{stage.label}</span>
            </button>
          </li>
        {/each}
      </ol>
    {/if}

    <form method="POST" action="?/addStage" use:addStageEnhance class="mt-3 space-y-2" novalidate>
      <input type="hidden" name="systemMemoryId" value={$addStageData.systemMemoryId} />
      <input type="hidden" name="conversationLoc" value={$addStageData.conversationLoc} />
      {#if addStageError || addStageIdentityError}
        <div
          role="alert"
          class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {addStageError ?? addStageIdentityError}
        </div>
      {/if}
      <LiveRegion>
        {#if addStageSaved}
          <div
            class="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
          >
            {addStageSaved}
          </div>
        {/if}
      </LiveRegion>
      <div class="flex items-start gap-2">
        <div class="min-w-0 flex-1">
          <input
            type="text"
            name="stageName"
            bind:value={$addStageData.stageName}
            placeholder={t('conversation.infoPanel.addStage.placeholder', 'New stage name…')}
            aria-label={t('conversation.infoPanel.addStage.placeholder', 'New stage name…')}
            aria-invalid={$addStageErrors.stageName?.[0] ? 'true' : undefined}
            aria-describedby={$addStageErrors.stageName?.[0] ? 'add-stage-name-error' : undefined}
            class="{inputClass} text-xs"
          />
          {#if $addStageErrors.stageName?.[0]}
            <p id="add-stage-name-error" class="mt-1 text-xs text-red-600 dark:text-red-400">
              {$addStageErrors.stageName[0]}
            </p>
          {/if}
        </div>
        <button
          type="submit"
          disabled={!$addStageData.stageName.trim() || $addStageSubmitting}
          class="shrink-0 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {$addStageSubmitting
            ? t('conversation.infoPanel.addStage.saving', 'Adding...')
            : t('conversation.infoPanel.addStage', '+ Add stage')}
        </button>
      </div>
      {#if addStageUnconfirmed}
        <div role="alert" class="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {addStageUnconfirmed}
        </div>
      {/if}
    </form>
  </div>
</aside>
