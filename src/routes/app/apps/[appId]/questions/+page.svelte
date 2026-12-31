<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { replaceState } from '$app/navigation';
  import { BRAND } from '$lib/brand';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import Breadcrumb from '$lib/components/Breadcrumb.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import ListPageNav from '$lib/components/ListPageNav.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { fmtRunTime } from '$lib/flow/runs';
  import { questionStateLabels } from '$lib/questions/labels';
  import type { ListAsker, QuestionListRow } from '$lib/server/app-questions';
  import { t } from '$lib/i18n/t';
  import type { ActionData, PageData } from './$types';
  import {
    SEARCH_MAX_LENGTH,
    SORT_KEYS,
    STATUS_FILTERS,
    askActionHref,
    questionsHref,
    setupActionHref,
    type PriorityKey,
    type SortKey,
    type StatusFilter,
  } from './filters';

  /**
   * portal#2235 (Questions P2): the App's Questions list. Read only: a row links to the question's own page, where the card
   * answers it. Every filter, sort and page is the server's (hrn:node:hadronmemory.com:specs:cor:dmo:140:09), so the table sorts and pages nothing itself.
   */
  let { data, form }: { data: PageData; form?: ActionData } = $props();

  const basePath = $derived(`/app/apps/${data.app.id}/questions`);
  const appHref = $derived(`/app/apps/${data.app.id}`);
  const appsHref = $derived(data.app.organizationId ? `/app/orgs/${data.app.organizationId}/apps` : '/app/apps');
  const filter = $derived(data.filter);
  // A question log read that answers APP_NOT_FOUND says the same thing the question read would.
  const read = $derived(data.logs?.kind === 'not-participant' ? ({ kind: 'not-participant' } as const) : data.questions);
  const rows = $derived<QuestionListRow[]>(read?.kind === 'ok' ? read.value.items : []);
  const total = $derived<number>(read?.kind === 'ok' ? read.value.total : 0);
  const people = $derived<{ id: string; name: string | null; handle: string | null }[]>(data.people.people);

  const STATUS_LABEL = $derived<Record<StatusFilter, string>>({
    pending: t('app.questions.status.pending', 'Pending'),
    answered: t('app.questions.status.answered', 'Answered'),
    all: t('app.questions.status.all', 'All'),
  });
  const SORT_LABEL = $derived<Record<SortKey, string>>({
    priority: t('app.questions.sort.priority', 'Priority'),
    newest: t('app.questions.sort.newest', 'Newest first'),
    oldest: t('app.questions.sort.oldest', 'Oldest first'),
    answered: t('app.questions.sort.answered', 'Recently answered'),
  });
  const PRIORITY_LABEL = $derived<Record<PriorityKey, string>>({
    low: t('app.questions.priority.low', 'Low'),
    normal: t('app.questions.priority.normal', 'Normal'),
    high: t('app.questions.priority.high', 'High'),
    urgent: t('app.questions.priority.urgent', 'Urgent'),
  });
  const PRIORITY_CHOICES = $derived<{ value: string; label: string }[]>([
    { value: '', label: t('app.questions.priority.any', 'Any priority') },
    { value: 'urgent', label: PRIORITY_LABEL.urgent },
    { value: 'high,urgent', label: t('app.questions.priority.high-up', 'High and urgent') },
    { value: 'normal', label: PRIORITY_LABEL.normal },
    { value: 'low', label: PRIORITY_LABEL.low },
  ]);
  const priorityValue = $derived(filter.priority.join(','));
  // A priority list typed into the URL that no choice names still shows, so the select never says "Any" while a filter applies.
  const priorityChoices = $derived(
    PRIORITY_CHOICES.some((c) => c.value === priorityValue)
      ? PRIORITY_CHOICES
      : [...PRIORITY_CHOICES, { value: priorityValue, label: filter.priority.map((p) => PRIORITY_LABEL[p]).join(', ') }],
  );
  // A person is shown by name, else handle, and never by account id (hrn:node:hadronmemory.com:specs:cor:dmo:140:09).
  const personName = (p: { name: string | null; handle: string | null }) => p.name ?? p.handle ?? t('app.questions.person.unnamed', 'Unnamed person');
  // The state labels, built once per render rather than once per row cell.
  const STATE_LABEL = $derived(questionStateLabels());
  const assigneeValue = $derived(filter.assignee.kind === 'user' ? filter.assignee.id : filter.assignee.kind);
  const assigneeUnlisted = $derived.by(() => {
    const a = filter.assignee;
    return a.kind === 'user' && !people.some((p) => p.id === a.id) ? a.id : null;
  });

  // The server's cap is 200 code points; a native maxlength counts UTF-16 units and would cut a valid emoji search short without a word.
  // The server trims the term and then caps it, so the space around a term never costs a character: only the trimmed term is counted.
  function capSearch(e: Event & { currentTarget: HTMLInputElement }) {
    const value = e.currentTarget.value;
    if ([...value.trim()].length <= SEARCH_MAX_LENGTH) return;
    const lead = value.length - value.trimStart().length;
    e.currentTarget.value = value.slice(0, lead) + [...value.slice(lead)].slice(0, SEARCH_MAX_LENGTH).join('');
  }

  const logs = $derived(data.logs?.kind === 'ok' ? data.logs.value : []);
  const setup = $derived(data.setup ?? null);
  // portal#3761: the App's first question, asked by App, for whoever can write its shared memory. After a refusal the form keeps what
  // was typed; QUESTION_LOG_AMBIGUOUS adds the logs to choose from, and the re-ask names the chosen one.
  const ask = $derived(data.ask ?? null);
  const asked = $derived(form?.ask ?? null);
  const askChoices = $derived(asked?.choices && asked.choices.length > 0 ? asked.choices : null);
  // portal#3756: the App's one list of default deciders and whether the viewer manages the App; the server's refusal is the gate.
  const appDeciders = $derived(data.appDeciders ?? null);
  const manages = $derived(appDeciders?.kind === 'ok' && appDeciders.viewerManages === true && !data.impersonating);
  const appList = $derived(appDeciders?.kind === 'ok' ? appDeciders.deciders : null);
  // #3793: the Default deciders section and every link to it read this one condition, so a link to #app-deciders can never point at nothing.
  const decidersShown = $derived(read?.kind !== 'not-participant' && appDeciders !== null);
  let decidersForm = $state<HTMLFormElement | null>(null);
  // Opens the deciders form and puts focus in it, for the link in a refusal and for the Set / Change button alike (#3793): the first person to
  // tick, or the reason when there is no one to choose from. Focus waits for the form to be on the page.
  async function openDeciders() {
    changing = true;
    await tick();
    (decidersForm?.querySelector<HTMLElement>('input[name=deciders]') ?? decidersForm?.querySelector<HTMLElement>('#app-deciders-reason'))?.focus();
  }
  // A second click on Ask sends nothing: the first submit holds the form (#3793). The page is rendered afresh by the answer, which resets it.
  let askSending = $state(false);
  const onAskSubmit = (e: SubmitEvent) => {
    if (askSending) { e.preventDefault(); return; }
    askSending = true;
  };
  // A page restored from the back-forward cache keeps this state and would come back with Ask disabled (#3794): reset it when the browser says so.
  const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) askSending = false; };
  // The note is said once: the ask lands here with asked=1, and after the page has shown it the parameter is taken out of the address, so a
  // reload or a bookmark does not repeat it (#3794). Kit's shallow replaceState moves the bar without a new load, so the note stays on screen.
  onMount(() => {
    if (!data.justAsked) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('asked');
    try { replaceState(url, {}); } catch { /* router not ready: the parameter stays until the next navigation */ }
  });
  // A refused save reopens its form with what was typed (the action hands the values back).
  // portal#3775: Cancel puts the refusal away with the form it came from: reopening shows the saved values and no error. It is the form
  // object that is remembered, so the next refusal (a new object) shows again. `$state.raw` keeps it the very object, not a proxy of it.
  // Each form dismisses only its own refusal: Cancel on one log's rename does not put away another log's, or the deciders'.
  let dismissedDeciders = $state.raw<unknown>(null);
  let dismissedRename = $state.raw<unknown>(null);
  const refusedDeciders = $derived(form?.appDeciders && 'error' in form.appDeciders && dismissedDeciders !== form ? form.appDeciders : null);
  const refusedRename = $derived(form?.renameLog && 'error' in form.renameLog && dismissedRename !== form ? form.renameLog : null);
  // Whether each form starts open is read once, when the page is made: a refused save is a plain POST that renders the page afresh with
  // `form` set, so the form opens on its refusal. Nothing re-seeds it after that; the buttons own it (and Cancel dismisses its own refusal too).
  // svelte-ignore state_referenced_locally
  let changing = $state(refusedDeciders !== null);
  // svelte-ignore state_referenced_locally
  let renaming = $state<string | null>(refusedRename?.logRef ?? null);
  // People ticked in the refused save who the form no longer offers: shown as a line and left out by the next Save, never dropped unsaid.
  const unavailableDeciders = $derived(refusedDeciders?.values ? refusedDeciders.values.deciders.filter((id) => !decidersChoices.some((c) => c.id === id)).length : 0);
  // Everyone who can be chosen: the App's people, plus anyone already on the list who is not among them.
  const decidersChoices = $derived.by(() => {
    const seen = new Set<string>();
    const out: { id: string; name: string | null; handle: string | null }[] = [];
    for (const p of [...(appList ?? []), ...people]) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
    return out;
  });
  const appActionHref = (name: 'setAppDeciders' | 'renameLog') => {
    const query = questionsHref('', filter).slice(1);
    return query ? `?/${name}&${query}` : `?/${name}`;
  };
  // After a refused submit the form shows what was chosen, not its defaults.
  const submitted = $derived(form?.createLog?.values ?? null);
  let pickedMemory = $state<string | null>(null);
  const chosenMemory = $derived(setup?.memories?.find((m) => m.id === (pickedMemory ?? submitted?.memoryId)) ?? setup?.memories?.[0] ?? null);
  // A term narrows the list like any filter: with one set, an empty list is "No questions match", never "none asked yet".
  const everything = $derived(filter.status === 'all' && filter.assignee.kind === 'all' && filter.priority.length === 0 && filter.search === '');
  const firstPageHref = $derived(questionsHref(basePath, filter, { offset: 0 }));
  const clearHref = $derived(questionsHref(basePath, filter, { status: 'all', assignee: { kind: 'all' }, priority: [], search: '', offset: 0 }));

  function actorOf(a: ListAsker | null): { name: string; urn: string | null } | null {
    if (!a) return null;
    // A worker or an App is shown by name with the URN the projection offers; a person by name or handle only.
    if (a.worker) return { name: a.worker.name ?? t('app.questions.worker.unnamed', 'Unnamed worker'), urn: a.worker.urn };
    if (a.user) return { name: personName(a.user), urn: null };
    if (a.app) return { name: a.app.name ?? t('app.questions.app.unnamed', 'Unnamed App'), urn: a.app.urn };
    return null;
  }
  const dateOf = fmtRunTime;
  const priorityText = (p: string | null) => (p ? (PRIORITY_LABEL[p.toLowerCase() as PriorityKey] ?? p) : PRIORITY_LABEL.normal);

  // The server sorts and filters (hrn:node:hadronmemory.com:specs:cor:dmo:140:09): no column sorts or searches this one page.
  const col = (c: PortalColumnDef<QuestionListRow>): PortalColumnDef<QuestionListRow> => ({ ...c, enableSorting: false, enableGlobalFilter: false });
  const columns: PortalColumnDef<QuestionListRow>[] = [
    col({ id: 'code', accessorFn: (r) => r.code, header: t('app.questions.col.code', 'Code'), enableHiding: false, size: 110 }),
    col({ id: 'title', accessorFn: (r) => r.title, header: t('app.questions.col.question', 'Question'), enableHiding: false, size: 340 }),
    col({ id: 'priority', accessorFn: (r) => r.priority ?? '', header: t('app.questions.col.priority', 'Priority'), size: 110 }),
    col({ id: 'state', accessorFn: (r) => r.state, header: t('app.questions.col.status', 'Status'), size: 190 }),
    col({ id: 'for', accessorFn: (r) => (r.effectiveAssignee ? personName(r.effectiveAssignee) : ''), header: t('app.questions.col.for', 'For'), size: 170 }),
    col({ id: 'askedBy', accessorFn: (r) => actorOf(r.askedBy)?.name ?? '', header: t('app.questions.col.asked-by', 'Asked by'), size: 300 }),
    col({ id: 'asked', accessorFn: (r) => r.askedAt ?? '', header: t('app.questions.col.asked', 'Asked'), size: 170 }),
    col({ id: 'answer', accessorFn: (r) => r.answer?.key ?? r.answer?.text ?? '', header: t('app.questions.col.answer', 'Answer'), size: 190 }),
  ];

  const table = createSvelteTable<QuestionListRow>({
    get data() { return rows; },
    columns,
    // The server sorts and pages (hrn:node:hadronmemory.com:specs:cor:dmo:140:09): a client-side sort would reorder this page alone.
    enableSorting: false,
    manualPagination: true,
    manualFiltering: true,
    enableGlobalFilter: false,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    initialState: { pagination: { pageIndex: 0, pageSize: 50 } },
  });
</script>

{#snippet askSection()}
<section aria-labelledby="questions-ask-title" class="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
  <h2 id="questions-ask-title" class="text-base font-semibold text-zinc-900 dark:text-white">{ask !== null ? t('app.questions.ask.title', 'Ask the first question') : t('app.questions.ask.title-log-exists', 'Ask a question')}</h2>
  {#if asked?.error}
    <p role="alert" class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {asked.error}
      {#if asked.code === 'QUESTION_NO_DECIDERS'}
        {#if manages && decidersShown}
          <!-- portal#3756: a manager sets the App's deciders on this page; the link opens that form. -->
          <a data-testid="question-ask-deciders" href="#app-deciders" onclick={openDeciders} class="font-medium underline">{t('app.questions.ask.choose-deciders', 'Choose who decides')}</a>
        {:else}
          <!-- Anyone else cannot change them: the App's page, where its managers are. -->
          <a data-testid="question-ask-deciders" href={appHref} class="font-medium underline">{t('app.questions.ask.open-app', 'Go to the App')}</a>
        {/if}
      {:else if asked.code === 'QUESTION_LOG_AMBIGUOUS' && !askChoices && asked.memoryId}
        <!-- #3768 BLIND: the server named logs but none usable, so there is nothing to choose here: the shared memory holds them. -->
        <a data-testid="question-ask-memory" href={`/app/memories/${encodeURIComponent(asked.memoryId)}`} class="font-medium underline">{t('app.questions.ask.open-memory', 'Open the shared memory')}</a>
      {/if}
    </p>
  {/if}
  {#if data.impersonating}
    <p class="text-sm text-amber-800 dark:text-amber-300">{t('question.ask.refusal.impersonation', 'Questions cannot be asked while impersonating.')}</p>
  {:else}
    <form method="POST" action={askActionHref(filter)} data-testid="question-ask" onsubmit={onAskSubmit} class="space-y-4">
      <div class="min-w-0">
        <label for="questions-ask-question" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.ask.question', 'Question')}</label>
        <input id="questions-ask-question" type="text" name="title" required value={asked?.values?.title ?? ''} autocomplete="off"
          class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
      </div>
      <div class="min-w-0">
        <label for="questions-ask-details" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.ask.details', 'Details')}</label>
        <textarea id="questions-ask-details" name="background" rows="4" value={asked?.values?.background ?? ''}
          class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"></textarea>
      </div>
      {#if askChoices}
        <!-- A choice inside the form, not a list to browse: the server names at most 20 logs, and the person picks one to ask in. -->
        <fieldset class="min-w-0">
          <legend class="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.ask.log', 'Log')}</legend>
          <div class="space-y-2">
            {#each askChoices as c, i (c.loc)}
              <div data-testid="question-ask-choice" class="flex items-start gap-2">
                <input id="questions-ask-log-{i}" type="radio" name="logLoc" value={c.loc} required class="mt-0.5 h-4 w-4 shrink-0" />
                <div class="min-w-0">
                  <label for="questions-ask-log-{i}" class="[overflow-wrap:anywhere] text-sm text-zinc-900 dark:text-white">{c.name}</label>
                  {#if c.urn}<div class="mt-1"><Urn value={c.urn} /></div>{/if}
                </div>
              </div>
            {/each}
          </div>
        </fieldset>
      {:else if ask !== null}
        <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('app.questions.ask.help', 'The first question starts this App’s question log, Questions. The App’s owners decide it, unless a manager of the App has chosen who decides.')}</p>
      {:else}
        <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('app.questions.ask.help-log-exists', 'The question goes in this App’s question log.')}</p>
      {/if}
      <button type="submit" disabled={askSending} class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">{askChoices ? t('app.questions.ask.submit-in-log', 'Ask in this log') : t('app.questions.ask.submit', 'Ask')}</button>
    </form>
  {/if}
</section>
{/snippet}

{#snippet setupBody(setup: NonNullable<PageData['setup']>)}
  {#if form?.createLog?.error}
    <p role="alert" class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{form.createLog.error}</p>
  {/if}
  {#if data.impersonating}
    <p class="text-sm text-amber-800 dark:text-amber-300">{t('app.questions.setup.impersonating', 'Questions cannot be set up while impersonating.')}</p>
  {:else if setup.memories === null}
    <p role="alert" class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{t('app.questions.setup.memories-failed', 'Couldn’t load the App’s memories. Reload to try again.')}</p>
  {:else if setup.memories.length === 0}
    <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('app.questions.setup.no-memory', 'This App has no memory that can hold a question log.')}</p>
  {:else}
    <form method="POST" action={setupActionHref(filter)} data-testid="question-log-setup" class="space-y-4">
      <div class="min-w-0">
        {#if setup.memories.length === 1}
          <span class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.setup.memory', 'Memory')}</span>
          <input type="hidden" name="memoryId" value={setup.memories[0].id} />
          <span class="[overflow-wrap:anywhere] text-sm text-zinc-900 dark:text-white">{setup.memories[0].name}</span>
          <div class="mt-1"><Urn value={setup.memories[0].urn} /></div>
        {:else}
          <label for="questions-setup-memory" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.setup.memory', 'Memory')}</label>
          <select id="questions-setup-memory" name="memoryId" value={chosenMemory?.id} onchange={(e) => (pickedMemory = e.currentTarget.value)} class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
            {#each setup.memories as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
          </select>
          {#if chosenMemory}<div class="mt-1"><Urn value={chosenMemory.urn} /></div>{/if}
        {/if}
      </div>
      {#if appList !== null}
        <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('app.questions.setup.app-deciders', 'The App’s default deciders decide. Each needs write access to the memory.')}</p>
      {:else if appDeciders?.kind === 'failed'}
        <!-- No deciders field in this state, by design: with the list unread the form cannot tell whether to ask, so it says what follows either way.
             The marker tells the action the field was withheld because of that, not because nobody was chosen (#3793). -->
        <input type="hidden" name="decidersUnread" value="1" />
        <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('app.questions.setup.app-deciders-failed', 'The App’s default deciders could not be loaded. Reload to try again. If it has a list, the new log takes it; if it has none, you will be asked who decides once it loads.')}</p>
      {:else}
      <fieldset class="min-w-0">
        <legend class="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.setup.deciders', 'Who decides')}</legend>
        {#if setup.deciders.fixed}
          {#each setup.deciders.people as p (p.id)}
            <input type="hidden" name="deciders" value={p.id} />
            <p class="text-sm text-zinc-900 dark:text-white">{personName(p)}</p>
          {/each}
        {:else}
          <div class="space-y-1">
            {#each setup.deciders.people as p (p.id)}
              <div class="flex items-center gap-2">
                <input id="questions-decider-{p.id}" type="checkbox" name="deciders" value={p.id} checked={submitted ? submitted.deciders.includes(p.id) : p.id === setup.viewer.id} class="h-4 w-4 shrink-0 rounded border-zinc-300" />
                <label for="questions-decider-{p.id}" class="text-sm text-zinc-900 dark:text-white">{personName(p)}</label>
              </div>
            {/each}
          </div>
        {/if}
        <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{setup.deciders.fixed
          ? (setup.deciders.reason === 'failed'
            ? t('app.questions.setup.deciders-help-failed', 'Only you are listed because the members could not be loaded. Reload to try again. You need write access to the memory.')
            : t('app.questions.setup.deciders-help-withheld', 'Only you can be named here, because the member list is not shown to you. You need write access to the memory.'))
          : t('app.questions.setup.deciders-help', 'Choose at least one. They need write access to the memory.')}</p>
      </fieldset>
      {/if}
      <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">{t('app.questions.setup.submit', 'Create question log')}</button>
    </form>
  {/if}
{/snippet}

<svelte:window onpageshow={onPageShow} />

<svelte:head><title>{t('app.questions.head', 'Questions')} · {data.app.name} · {BRAND}</title></svelte:head>

<div class="space-y-4">
  <Breadcrumb items={[
    { label: t('app.questions.crumb.apps', 'Apps'), href: appsHref },
    { label: data.app.name, href: appHref },
    { label: t('app.questions.crumb.questions', 'Questions') },
  ]} />

  <h1 class="text-xl font-bold text-zinc-900 dark:text-white">
    <span class="font-normal text-zinc-400">{t('app.questions.title.prefix', 'Questions:')}</span> {data.app.name}
  </h1>

  {#if read?.kind !== 'not-participant'}
    <nav aria-label={t('app.questions.status.label', 'Filter questions by status')} class="flex flex-wrap items-center gap-1.5">
      {#each STATUS_FILTERS as s (s)}
        <a
          href={questionsHref(basePath, filter, { status: s, offset: 0 })}
          aria-current={filter.status === s ? 'page' : undefined}
          class="rounded-full px-2.5 py-1 text-xs font-medium {filter.status === s
            ? 'bg-indigo-600 text-white'
            : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'}"
        >{STATUS_LABEL[s]}</a>
      {/each}
    </nav>

    <form method="GET" action={basePath} class="flex min-w-0 flex-wrap items-end gap-3" aria-label={t('app.questions.form.label', 'Filter and sort questions')}>
      <input type="hidden" name="status" value={filter.status} />
      <div class="min-w-0 basis-60">
        <label for="questions-search" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.filter.search', 'Search')}</label>
        <input id="questions-search" type="search" name="search" value={filter.search} oninput={capSearch} autocomplete="off" aria-describedby="questions-search-help"
          class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
        <p id="questions-search-help" class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('app.questions.filter.search-help', 'Finds a question by its code or title.')}</p>
      </div>
      <div class="min-w-0 basis-60">
        <label for="questions-assignee" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.filter.assignee', 'For')}</label>
        <select id="questions-assignee" name="assignee" value={assigneeValue}
          class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
          <option value="me">{t('app.questions.assignee.me', 'Mine and unassigned')}</option>
          <option value="all">{t('app.questions.assignee.all', 'Everyone')}</option>
          {#each people as p (p.id)}<option value={p.id}>{personName(p)}</option>{/each}
          {#if assigneeUnlisted}<option value={assigneeUnlisted}>{assigneeUnlisted}</option>{/if}
        </select>
        {#if data.people.withheld}
          <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('app.questions.people.withheld', 'The member list is not shown to you, so only your own and everyone’s questions can be chosen.')}</p>
        {:else if data.people.failed}
          <p class="mt-1 text-xs text-amber-800 dark:text-amber-300">{t('app.questions.people.failed', 'Couldn’t load the members, so they are not listed here.')}</p>
        {/if}
      </div>
      <div class="min-w-0 basis-40">
        <label for="questions-priority" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.filter.priority', 'Priority')}</label>
        <select id="questions-priority" name="priority" value={priorityValue}
          class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
          {#each priorityChoices as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
        </select>
      </div>
      <div class="min-w-0 basis-40">
        <label for="questions-sort" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.filter.sort', 'Sort')}</label>
        <select id="questions-sort" name="sort" value={filter.sort}
          class="w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
          {#each SORT_KEYS as s (s)}<option value={s}>{SORT_LABEL[s]}</option>{/each}
        </select>
      </div>
      <!-- A select that submits on change reloads the page once per arrow key (WCAG 3.2.2), so the choice is applied with this button. -->
      <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">{t('app.questions.filter.apply', 'Apply')}</button>
    </form>
  {/if}


  <!-- One live region, always mounted: its content (the count, an empty state, the not-participant note) comes and goes inside it, so a change is announced once (portal#2344). -->
  <LiveRegion class="space-y-1 text-sm text-zinc-600 dark:text-zinc-300">
    <!-- #3793: the ask redirects here with asked=1. The view keeps its filter, so the new question may not be in the list: say so, and offer all.
         Content of this one region, which the list's own count and empty states share (a second region would break "one status region"). -->
    {#if data.justAsked && read?.kind !== 'not-participant'}
      <p data-testid="question-just-asked" class="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
        {t('app.questions.just-asked', 'Your question was asked.')}
        {#if !everything}
          {t('app.questions.just-asked-filtered', 'This list is filtered, so it may not show it.')}
          <a href={clearHref} class="font-medium underline">{t('app.questions.just-asked-all', 'Show all questions')}</a>
        {/if}
      </p>
    {/if}
    {#if read?.kind === 'not-participant'}
      <div data-testid="questions-not-participant" class="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <p class="font-medium text-zinc-900 dark:text-white">{t('app.questions.not-participant.title', 'You don’t take part in this App’s questions.')}</p>
        <p class="mt-1 text-zinc-600 dark:text-zinc-400">{t('app.questions.not-participant.body', 'If you should see them, ask the App’s owner to add you.')}</p>
        {#if data.impersonating}
          <p class="mt-2 text-amber-800 dark:text-amber-300">{t('app.questions.not-participant.impersonating', 'You’re viewing as {user}, who doesn’t take part.', { user: data.impersonating })}</p>
        {/if}
      </div>
    {:else if read?.kind === 'ok'}
      {#if rows.length > 0}
        <p>{total === 1 ? t('app.questions.count.one', '1 question') : t('app.questions.count.many', '{n} questions', { n: total })}</p>
      {:else if total > 0}
        <p data-empty="past-end">{t('app.questions.empty.past-end', 'No questions on this page.')} <a href={firstPageHref} class="text-indigo-600 hover:underline dark:text-indigo-300">{t('app.questions.empty.first-page', 'Go to the first page')}</a></p>
      {:else if data.logs?.kind === 'ok' && data.logs.value.length === 0}
        <p data-empty="no-log">{t('app.questions.empty.no-log', 'No questions have been asked in this App yet.')}</p>
      {:else if data.logs?.kind === 'ok' && everything}
        <p data-empty="none">{t('app.questions.empty.none', 'No questions have been asked yet.')}</p>
      {:else if data.logs?.kind === 'ok'}
        <p data-empty="no-match">{t('app.questions.empty.no-match', 'No questions match.')} <a href={clearHref} class="text-indigo-600 hover:underline dark:text-indigo-300">{t('app.questions.empty.clear', 'Clear the filters')}</a></p>
      {/if}
    {/if}
  </LiveRegion>

  {#if read?.kind !== 'not-participant' && asked && !ask}
    <!-- portal#3761 (QA P3): the page changed under the form (a log made, the shared memory gone) and the ask was refused. The loader
         no longer offers the form, but the refusal, what was typed and any logs to choose from still show, so the person can act. -->
    {@render askSection()}
  {/if}

  {#if decidersShown}
    <section id="app-deciders" data-testid="app-deciders" aria-labelledby="app-deciders-title" class="space-y-2 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 id="app-deciders-title" class="text-base font-semibold text-zinc-900 dark:text-white">{t('app.questions.deciders.title', 'Default deciders')}</h2>
      {#if appDeciders.kind === 'failed'}
        <p role="alert" class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{t('app.questions.deciders.load-failed', 'Couldn’t load the default deciders. Reload to try again.')}</p>
      {:else}
        {#if refusedDeciders}
          <p role="alert" class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{refusedDeciders.error}</p>
        {/if}
        {#if appList === null}
          <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('app.questions.deciders.none', 'No default deciders yet.')}</p>
        {:else}
          <ul class="space-y-1 text-sm">
            {#each appList as d (d.id)}
              <li class="min-w-0"><span class="[overflow-wrap:anywhere] text-zinc-900 dark:text-white">{personName(d)}</span>{#if d.urn}<div class="mt-0.5"><Urn value={d.urn} /></div>{/if}</li>
            {/each}
          </ul>
        {/if}
        {#if manages && !changing}
          <button type="button" onclick={openDeciders} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{appList === null ? t('app.questions.deciders.set', 'Set') : t('app.questions.deciders.change', 'Change')}</button>
        {:else if manages}
          <form method="POST" action={appActionHref('setAppDeciders')} bind:this={decidersForm} class="space-y-3">
            <fieldset class="min-w-0">
              <legend class="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.deciders.who', 'Who decides')}</legend>
              <div class="space-y-1">
                {#each decidersChoices as p (p.id)}
                  <div class="flex items-center gap-2">
                    <input id="app-decider-{p.id}" type="checkbox" name="deciders" value={p.id} checked={refusedDeciders?.values ? refusedDeciders.values.deciders.includes(p.id) : (appList ?? []).some((d) => d.id === p.id)} class="h-4 w-4 shrink-0 rounded border-zinc-300" />
                    <label for="app-decider-{p.id}" class="text-sm text-zinc-900 dark:text-white">{personName(p)}</label>
                  </div>
                {/each}
              </div>
              {#if unavailableDeciders > 0}
                <p data-testid="deciders-unavailable" class="mt-1 text-sm text-amber-800 dark:text-amber-300">{data.people.withheld || data.people.failed
                  ? (unavailableDeciders === 1 ? t('app.questions.deciders.unavailable-unknown-one', 'One person you chose is not shown, because the member list is not available. Saving leaves them out.') : t('app.questions.deciders.unavailable-unknown-many', '{n} people you chose are not shown, because the member list is not available. Saving leaves them out.', { n: unavailableDeciders }))
                  : unavailableDeciders === 1 ? t('app.questions.deciders.unavailable-one', 'One person you chose is no longer available. Saving leaves them out.') : t('app.questions.deciders.unavailable-many', '{n} people you chose are no longer available. Saving leaves them out.', { n: unavailableDeciders })}</p>
              {/if}
              <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('app.questions.deciders.help', 'Choose between 1 and {max} people. Questions already asked keep theirs. A person needs write access to a memory to decide in it.', { max: 20 })}</p>
            </fieldset>
            <div>
              <label for="app-deciders-reason" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.deciders.reason', 'Why')}</label>
              <input id="app-deciders-reason" name="reason" value={refusedDeciders?.values?.reason ?? ''} required class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
            </div>
            <div class="flex gap-2">
              <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">{t('app.questions.deciders.save', 'Save')}</button>
              <button type="button" onclick={() => { changing = false; dismissedDeciders = form; }} class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{t('app.questions.deciders.cancel', 'Cancel')}</button>
            </div>
          </form>
        {/if}
      {/if}
    </section>
  {/if}

  {#if read?.kind !== 'not-participant' && logs.length > 0}
    <!-- The logs this App's agents ask into: each with its URN. Who decides is the App's one list above once it has one. -->
    <div class="space-y-2">
      {#each logs as l (l.id)}
        <div data-testid="question-log" class="rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800">
          {#if l.portalUrl}<a href={l.portalUrl} class="font-medium text-indigo-600 hover:underline dark:text-indigo-300">{l.name}</a>{:else}<span class="font-medium">{l.name}</span>{/if}
          <div class="mt-1"><Urn value={l.urn} /></div>
          {#if appDeciders?.kind === 'failed'}
            <p class="mt-1 text-zinc-600 dark:text-zinc-300">{t('app.questions.log.deciders-failed', 'Who decides could not be loaded. Reload to try again.')}</p>
          {:else if appList === null}
            <p class="mt-1 text-zinc-600 dark:text-zinc-300">{l.defaultDeciders.length > 0 ? t('app.questions.log.decided-by', 'Decided by: {names}', { names: l.defaultDeciders.map(personName).join(', ') }) : t('app.questions.log.no-deciders', 'No one is named to decide.')}</p>
          {/if}
          {#if refusedRename && refusedRename.logRef === l.id}
            <p role="alert" class="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{refusedRename.conflict ? t('app.questions.rename.conflict', 'Someone else changed it: it is now “{name}”. Save again to replace it.', { name: l.name }) : refusedRename.error}</p>
          {/if}
          {#if manages && renaming !== l.id}
            <button type="button" aria-label={t('app.questions.rename.open-named', 'Rename {name}', { name: l.name })} onclick={() => (renaming = l.id)} class="mt-2 rounded-lg border border-zinc-300 px-3 py-1 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{t('app.questions.rename.open', 'Rename')}</button>
          {:else if manages}
            <form method="POST" action={appActionHref('renameLog')} class="mt-2 space-y-2">
              <input type="hidden" name="logRef" value={l.id} />
              <input type="hidden" name="revision" value={l.revSeq} />
              <div>
                <label for="rename-name-{l.id}" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.rename.name', 'Name')}</label>
                <input id="rename-name-{l.id}" name="name" value={refusedRename?.logRef === l.id ? refusedRename.values?.name ?? l.name : l.name} required maxlength="300" class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
              </div>
              <div>
                <label for="rename-reason-{l.id}" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('app.questions.rename.reason', 'Why')}</label>
                <input id="rename-reason-{l.id}" name="reason" value={refusedRename?.logRef === l.id ? refusedRename.values?.reason ?? '' : ''} required class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
              </div>
              <div class="flex gap-2">
                <button type="submit" class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">{t('app.questions.rename.save', 'Save')}</button>
                <button type="button" onclick={() => { renaming = null; if (refusedRename?.logRef === l.id) dismissedRename = form; }} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{t('app.questions.rename.cancel', 'Cancel')}</button>
              </div>
            </form>
          {/if}
        </div>
      {/each}
    </div>
  {:else if read?.kind !== 'not-participant' && ask}
    {@render askSection()}
    {#if setup}
      <!-- Setting the log up by hand stays: another memory, other deciders. Open when its own action just answered. -->
      <details data-testid="question-log-setup-fold" open={form?.createLog ? true : undefined} class="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <summary class="cursor-pointer text-sm font-medium text-zinc-800 dark:text-zinc-200">{t('app.questions.setup.fold', 'Choose the memory and who decides instead')}</summary>
        <div class="mt-3 space-y-3">{@render setupBody(setup)}</div>
      </details>
    {/if}
  {:else if read?.kind !== 'not-participant' && setup}
    <section aria-labelledby="questions-setup-title" class="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 id="questions-setup-title" class="text-base font-semibold text-zinc-900 dark:text-white">{t('app.questions.setup.title', 'Set up questions for this App')}</h2>
      {@render setupBody(setup)}
    </section>
  {/if}

  {#if read?.kind !== 'not-participant'}
    {#if read?.kind === 'failed'}
      <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
        {t('app.questions.load-failed', 'Couldn’t load questions. This is a loading failure, not an empty list. Reload to try again.')}
      </div>
    {:else}
      {#if rows.length === 0 && data.logs?.kind === 'failed'}
        <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {t('app.questions.logs-failed', 'Couldn’t check whether this App has a question log. Reload to try again.')}
        </div>
      {/if}

      {#if rows.length > 0}
        <DataTable {table} listKey="app-questions:list" showSearch={false} showFooter={false} searchPlaceholder="" searchAriaLabel="">
          {#snippet cell(c, row)}
            {@const asker = actorOf(row.askedBy)}
            {#if c.column.id === 'code'}
              <!-- Plain text: the title is the row's one link, so a keyboard user meets one tab stop per question. -->
              <span class="font-mono">{row.code}</span>
            {:else if c.column.id === 'title'}
              {#if row.portalUrl}<a href={row.portalUrl} title={row.title} class="[overflow-wrap:anywhere] font-medium text-indigo-600 hover:underline dark:text-indigo-300">{row.title}</a>{:else}<span class="[overflow-wrap:anywhere] font-medium">{row.title}</span>{/if}
            {:else if c.column.id === 'priority'}
              <span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">{priorityText(row.priority)}</span>
            {:else if c.column.id === 'state'}
              <span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">{STATE_LABEL[row.state] ?? row.state}</span>
            {:else if c.column.id === 'for'}
              {#if row.effectiveAssignee}<span class="[overflow-wrap:anywhere]">{personName(row.effectiveAssignee)}</span>
              {:else}<span class="text-zinc-500 dark:text-zinc-400">{t('app.questions.any-decider', 'Any decider')}</span>{/if}
            {:else if c.column.id === 'askedBy'}
              {#if asker}
                <span class="inline-flex min-w-0 flex-col">
                  <span class="[overflow-wrap:anywhere]">{asker.name}</span>
                  {#if asker.urn}<Urn value={asker.urn} />{/if}
                </span>
              {:else}<span class="text-zinc-500">—</span>{/if}
            {:else if c.column.id === 'asked'}
              <span class="text-zinc-500 dark:text-zinc-400">{dateOf(row.askedAt)}</span>
            {:else if c.column.id === 'answer'}
              {#if row.answer}
                <span data-testid="question-answer" class="inline-flex flex-col">
                  <span class="[overflow-wrap:anywhere] font-medium">{row.answer.key ?? t('app.questions.answer.text', 'text')}</span>
                  <span class="text-xs text-zinc-500 dark:text-zinc-400">{dateOf(row.answer.at ?? row.answeredAt)}</span>
                </span>
              {/if}
            {/if}
          {/snippet}
        </DataTable>
      {/if}
      {#if data.navigation && (data.navigation.total > 0 || data.navigation.offset > 0)}
        <ListPageNav page={data.navigation} label={t('app.questions.pages', 'Questions pages')} />
      {/if}
    {/if}
  {/if}
</div>
