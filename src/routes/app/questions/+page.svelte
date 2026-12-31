<script lang="ts">
  import { sameUrn } from '$lib/urn/scheme';
  import { BRAND } from '$lib/brand';
  import { tick, untrack } from 'svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import QuestionCard from '$lib/components/questions/QuestionCard.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { fmtRunTime } from '$lib/flow/runs';
  import { questionStateLabels } from '$lib/questions/labels';
  import { questionResultOf } from '$lib/questions/action-kinds';
  import type { QuestionActor, QuestionCardData } from '$lib/questions/types';
  import type { WaitingRow } from '$lib/server/waiting-questions';
  import { t } from '$lib/i18n/t';
  import { WAITING_LIMIT } from '$lib/questions/waiting';
  import type { ActionData, PageData } from './$types';

  /**
   * portal#3091 — "Waiting on me": the OPEN questions the caller decides, across Apps, answered in place. The server's
   * `awaitingMe` read is the gate: the table sorts and filters nothing, it shows the server's order (urgent first).
   * "Answer" opens the question's own card in a panel under the table. An answered row stays, marked, with its undo, until
   * the page is left or refreshed, because the next read no longer lists it (hrn:node:hadronmemory.com:specs:cor:dmo:140:09).
   */
  let { data, form }: { data: PageData; form?: ActionData } = $props();

  const fresh = $derived<WaitingRow[]>(data.waiting.kind === 'ok' ? data.waiting.items : []);
  // The server's `total` is exact, so more than one page exists only when it exceeds what came back.
  const total = $derived(data.waiting.kind === 'ok' ? data.waiting.total : 0);
  const capped = $derived(data.waiting.kind === 'ok' && data.waiting.total > data.waiting.items.length);
  // portal#3756: the narrower list leaves out a question assigned to someone else and counts it; `?others=1` lists those.
  const inOthersList = $derived(data.others === true);
  const assignedToOthers = $derived(data.waiting.kind === 'ok' ? (data.waiting.assignedToOthers ?? 0) : 0);

  // The whole list, read successfully. A failed, too-large or capped read says nothing about a question it leaves out.
  const wholeList = (read: PageData['waiting']) => (read.kind === 'ok' && read.total <= read.items.length ? read.items : null);

  let shown = $state<WaitingRow[]>(untrack(() => fresh));
  // A row that was answered (or tried) here, as it stood at submit. SvelteKit's `update()` re-reads the page BEFORE it applies the
  // action result, so the read that drops an answered row can land first: the row is therefore kept at submit, never when the result
  // arrives, and a result that comes back later only updates it (portal#3091, found by the LOCAL, BLIND and QA seats).
  let kept = $state<Record<string, WaitingRow>>({});
  let answeredHere = $state<Record<string, true>>({});
  // An undone row is open again but the read in hand may not list it (capped, failed or too large). It is kept until a read
  // does, or a read of the whole list leaves it out.
  let undone = $state<Record<string, true>>({});
  let selectedId = $state<string | null>(null);
  let heading = $state<HTMLElement>();

  // portal#3109: what the writes tried here came back with, by question id, until a later one succeeds or the page is left.
  // A refusal is kept here and not read from `form`, which holds only the latest result.
  type Refusal = { kind: string; error: string; conflict: boolean };
  let refusals = $state<Record<string, Refusal>>({});
  // Writes sent and not yet answered. A row is never marked "No longer waiting" while one is out.
  let writing = $state<Record<string, number>>({});
  // A refused row a later read no longer lists (withdrawn, or answered by someone else; the portal does not ask which).
  let stopped = $state<Record<string, boolean>>({});

  // A write was answered. A refusal is kept against its question; a success puts the updated question in its row, where an
  // answer stays on screen and an undo hands the row back to the read.
  $effect(() => {
    const f = form as { kind?: string; ok?: boolean; error?: string; code?: string; ref?: string; question?: QuestionCardData } | null | undefined;
    if (!f?.kind) return;
    untrack(() => {
      const row = f.question
        ? (shown.find((r) => r.id === f.question!.id) ?? kept[f.question.id])
        : (shown.find((r) => sameUrn(r.urn, f.ref)) ?? Object.values(kept).find((r) => sameUrn(r.urn, f.ref)));
      if (!row) return;
      if (!f.ok) {
        if (f.error) refusals[row.id] = { kind: f.kind!, error: f.error, conflict: f.code === 'NODE_WRITE_CONFLICT' };
        return;
      }
      if (!f.question) return;
      delete refusals[row.id];
      delete stopped[row.id];
      delete undone[row.id];
      const merged: WaitingRow = { ...row, ...f.question, viewerId: row.viewerId, impersonating: row.impersonating };
      if (f.kind === 'answerQuestion') {
        kept[row.id] = merged;
        answeredHere[row.id] = true;
      } else {
        delete answeredHere[row.id];
      }
      // The read ran before this result, so one that no longer lists an undone question has not dropped its row yet.
      const listed = fresh.some((r) => r.id === row.id);
      const gone = f.kind !== 'answerQuestion' && !listed && !!wholeList(data.waiting);
      if (f.kind !== 'answerQuestion') {
        if (listed || gone) delete kept[row.id];
        else {
          kept[row.id] = merged;
          undone[row.id] = true;
        }
      }
      // A new array, never `shown[i] = merged`: the table keeps its rows until the data's identity changes (QA F8).
      shown = gone ? shown.filter((r) => r.id !== row.id) : shown.map((r) => (r.id === row.id ? merged : r));
    });
  });
  // Only the whole list says a question is no longer waiting. An answer accepted from here leaves the list too, and is not this case.
  // A read that lists the question says it is waiting, whole or capped (portal#3180); a capped one that leaves it out says nothing.
  $effect(() => {
    const whole = wholeList(data.waiting);
    const items = whole ?? fresh;
    const listed = new Set(items.map((r) => r.id));
    for (const id of Object.keys(refusals)) {
      if (writing[id] || answeredHere[id]) continue;
      if (listed.has(id)) stopped[id] = false;
      else if (whole) stopped[id] = true;
    }
  });
  // The read came back: its rows, with the rows kept here put back where they were.
  $effect(() => {
    const next = fresh.slice();
    untrack(() => {
      const ids = new Set(next.map((r) => r.id));
      const whole = !!wholeList(data.waiting);
      for (const id of Object.keys(undone)) {
        if (!ids.has(id) && !whole) continue;
        delete kept[id];
        delete undone[id];
      }
      for (const r of next) if (kept[r.id]) kept[r.id] = r;
      shown.forEach((r, i) => {
        if (kept[r.id] && !ids.has(r.id)) next.splice(Math.min(i, next.length), 0, kept[r.id]);
      });
      shown = next;
    });
  });

  // Keep a row the moment a write is sent from its card. The card calls this only once its own cancel guards have passed
  // (portal#3166), so a press that sends nothing keeps nothing, and the request has not yet started.
  function keep(id: string) {
    const row = shown.find((r) => r.id === id);
    if (!row) return;
    kept[id] = $state.snapshot(row) as WaitingRow;
    // Tried again: from here it is kept like any other tried row, whatever the reads say.
    delete undone[id];
  }
  // Counted where the request starts and ends (the card's enhance), never from the DOM: a press that sends nothing, or a
  // request that brings no result back, would otherwise leave the row "in flight" for good.
  function sending(id: string) {
    keep(id);
    writing[id] = (writing[id] ?? 0) + 1;
    return () => void writing[id]--;
  }

  const selected = $derived(shown.find((r) => r.id === selectedId) ?? null);
  const selectedStopped = $derived(!!selected && !!stopped[selected.id]);
  // A result belongs to the question it was raised on (the action echoes its ref), not to whichever one is open when it arrives.
  // A question's refusal outlives later results; it is held back while that question is sending again, so a repeat is announced.
  const result = $derived.by(() => {
    if (!selected) return null;
    const refused = refusals[selected.id];
    if (refused) return writing[selected.id] ? null : { kind: refused.kind, ok: false, error: refused.error };
    return sameUrn((form as { ref?: string } | null | undefined)?.ref, selected.urn) ? questionResultOf(form) : null;
  });

  // The open card can be replaced by the notice, or leave with its row. Focus that went with it goes to the notice, or to the
  // page heading; focus the reader put elsewhere is left there.
  async function catchFocus(to: () => HTMLElement | null | undefined) {
    await tick();
    if (!document.activeElement || document.activeElement === document.body) to()?.focus();
  }
  $effect(() => {
    if (selectedStopped) untrack(() => void catchFocus(() => document.getElementById('question-card-title')));
  });
  $effect(() => {
    if (selectedId !== null && !selected) {
      untrack(() => {
        selectedId = null;
        void catchFocus(() => heading);
      });
    }
  });

  async function toggle(id: string) {
    if (selectedId === id) return close(id);
    selectedId = id;
    await tick();
    const panel = document.getElementById('waiting-panel');
    panel?.scrollIntoView?.({ block: 'start' });
    document.getElementById('question-card-title')?.focus({ preventScroll: true });
  }
  async function close(id: string) {
    selectedId = null;
    await tick();
    document.querySelector<HTMLElement>(`[data-testid=waiting-answer][data-question-id="${CSS.escape(id)}"]`)?.focus();
  }

  const STATE_LABEL = $derived(questionStateLabels());
  const PRIORITY_LABEL = $derived<Record<string, string>>({
    URGENT: t('waiting.priority.urgent', 'Urgent'),
    HIGH: t('waiting.priority.high', 'High'),
    NORMAL: t('waiting.priority.normal', 'Normal'),
    LOW: t('waiting.priority.low', 'Low'),
  });
  // A person by name and handle only, never an id; a worker or App by name (with its URN where the read offers one).
  const personName = (p: { name: string | null; handle: string | null }) => p.name ?? p.handle ?? t('waiting.person.unnamed', 'Unnamed person');
  function asker(a: QuestionActor | null): { name: string; urn: string | null } | null {
    if (!a) return null;
    if (a.worker) return { name: a.worker.name ?? a.worker.handle ?? t('waiting.worker.unnamed', 'Unnamed worker'), urn: null };
    if (a.app) return { name: a.app.name ?? a.app.handle ?? t('waiting.app.unnamed', 'Unnamed App'), urn: null };
    if (a.user) return { name: personName(a.user), urn: null };
    return null;
  }
  const others = (r: WaitingRow) => r.deciders.filter((d) => d.id !== r.viewerId);
  const recommended = (r: WaitingRow) => {
    const o = r.options.find((x) => x.key === r.recommendation?.key);
    return o ? `${o.key}: ${o.label}` : (r.recommendation?.key ?? '');
  };
  const opensPanel = (r: WaitingRow) => r.tier !== 'SIGNED' || r.answered || !!stopped[r.id];
  const opens = (r: WaitingRow) => r.answered || !!stopped[r.id];
  // These two states' labels already begin "Answered" (portal#3109).
  const answeredMark = (state: string) => {
    const label = STATE_LABEL[state] ?? state;
    return state === 'ANSWERED_UNCONFIRMED' || state === 'STALE' ? label : `${t('waiting.answered', 'Answered')} · ${label}`;
  };

  // The server sorts: no column sorts or searches this one page.
  const col = (c: PortalColumnDef<WaitingRow>): PortalColumnDef<WaitingRow> => ({ ...c, enableSorting: false, enableGlobalFilter: false });
  const baseColumns: PortalColumnDef<WaitingRow>[] = [
    col({ id: 'title', accessorFn: (r) => r.title, header: t('waiting.col.question', 'Question'), enableHiding: false, size: 340 }),
    col({ id: 'priority', accessorFn: (r) => r.priority ?? '', header: t('waiting.col.priority', 'Priority'), size: 110 }),
    col({ id: 'app', accessorFn: (r) => r.app?.name ?? '', header: t('waiting.col.app', 'App'), size: 170 }),
    col({ id: 'askedBy', accessorFn: (r) => asker(r.askedBy)?.name ?? '', header: t('waiting.col.asked-by', 'Asked by'), size: 170 }),
    col({ id: 'asked', accessorFn: (r) => r.askedAt ?? '', header: t('waiting.col.asked', 'Asked'), size: 170 }),
    col({ id: 'neededBy', accessorFn: (r) => r.neededBy ?? '', header: t('waiting.col.needed-by', 'Needed by'), size: 170 }),
    col({ id: 'recommended', accessorFn: (r) => recommended(r), header: t('waiting.col.recommended', 'Recommended'), size: 200 }),
    col({ id: 'answer', accessorFn: () => '', header: t('waiting.col.answer', 'Answer'), enableHiding: false, size: 150 }),
  ];
  // The list of questions assigned to others shows who each is assigned to, after who asked.
  const columns = baseColumns;
  const columnsOthers: PortalColumnDef<WaitingRow>[] = baseColumns.flatMap((c) => c.id === 'askedBy'
    ? [c, col({ id: 'assignee', accessorFn: (r) => r.effectiveAssignee?.name ?? '', header: t('waiting.col.assigned-to', 'Assigned to'), size: 170 })]
    : [c]);
  const tableFor = (cols: PortalColumnDef<WaitingRow>[]) => createSvelteTable<WaitingRow>({
    get data() { return shown; },
    columns: cols,
    getRowId: (r) => r.id,
    enableSorting: false,
    manualPagination: true,
    manualFiltering: true,
    enableGlobalFilter: false,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    initialState: { pagination: { pageIndex: 0, pageSize: WAITING_LIMIT } },
  });
  const waitingTable = tableFor(columns);
  const othersTable = tableFor(columnsOthers);
  const table = $derived(inOthersList ? othersTable : waitingTable);
</script>

<svelte:head><title>{inOthersList ? t('waiting.others.head', 'Assigned to others') : t('waiting.head', 'Waiting on me')} · {BRAND}</title></svelte:head>

<div class="space-y-4">
  <h1 bind:this={heading} tabindex="-1" class="rounded text-xl font-bold text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-white">{inOthersList ? t('waiting.others.title', 'Assigned to others') : t('waiting.title', 'Waiting on me')}</h1>
  {#if inOthersList}
    <p class="text-sm"><a href="/app/questions" class="text-sky-700 underline hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300">{t('waiting.others.back', 'Back to waiting on me')}</a></p>
  {/if}

  <!-- One live region, always mounted: its text comes and goes inside it, so a change is announced once (portal#2344). -->
  <LiveRegion class="space-y-1 text-sm text-zinc-600 dark:text-zinc-300">
    {#if data.waiting.kind === 'ok'}
      {#if shown.length === 0}
        <!-- Under impersonation the server answers an empty page that means "not shown", never "nothing waiting" (portal#3173). -->
        {#if data.impersonating !== null}
          <p class="text-amber-800 dark:text-amber-300">{t('waiting.impersonating', 'Questions are not shown while viewing as {user}.', { user: data.impersonating })}</p>
        {:else}
          <p data-testid="waiting-empty">{inOthersList ? t('waiting.others.empty', 'Nothing is assigned to others.') : t('waiting.empty', 'Nothing is waiting on you.')}</p>
        {/if}
      {:else}
        <!-- Rows answered here stay on screen after the server stops counting them. -->
        <p>{total === 0 ? (inOthersList ? t('waiting.others.none-left', 'Nothing else is assigned to others.') : t('waiting.count.none-left', 'Nothing else is waiting on you.')) : total === 1 ? t('waiting.count.one', '1 question') : t('waiting.count.many', '{n} questions', { n: total })}</p>
        {#if capped}<p data-testid="waiting-capped">{t('waiting.capped', 'Showing the first {n} questions. There may be more.', { n: WAITING_LIMIT })}</p>{/if}
      {/if}
      <!-- portal#3756: a question assigned to someone else is counted here, never dropped; the link lists them. -->
      {#if !inOthersList && assignedToOthers > 0}
        <p><a data-testid="waiting-others-link" href="/app/questions?others=1" class="text-sky-700 underline hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300">{assignedToOthers === 1 ? t('waiting.others.count-one', '1 assigned to someone else') : t('waiting.others.count', '{n} assigned to others', { n: assignedToOthers })}</a></p>
      {/if}
    {:else if data.waiting.kind === 'too-large'}
      <p data-testid="waiting-too-large" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{inOthersList ? t('waiting.others.too-large', 'Too many questions to list. Nothing is shown, which does not mean nothing is assigned to others.') : t('waiting.too-large', 'Too many questions to list. Nothing is shown, which does not mean nothing is waiting on you.')}</p>
    {/if}
  </LiveRegion>

  {#if data.waiting.kind === 'failed'}
    <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {t('waiting.load-failed', 'Couldn’t load your questions. This is a loading failure, not an empty list. Reload to try again.')}
    </div>
  {/if}

  {#if shown.length > 0}
    <!-- portal#3407: the container the title cell measures its phone room against (the table's own width, not the screen's). -->
    <div class="@container">
    <DataTable
      {table}
      listKey={inOthersList ? 'questions:waiting-others' : 'questions:waiting'}
      showSearch={false}
      showFooter={false}
      searchPlaceholder=""
      searchAriaLabel=""
      stickyEndColumn="answer"
      rowAttrs={(r) => ({ 'aria-current': r.id === selectedId ? 'true' : undefined })}
      rowClass={(r) => (r.id === selectedId ? '[&>td:first-child]:shadow-[inset_3px_0_0_var(--color-sky-500)]' : '')}
    >
      {#snippet cell(c, row)}
        {@const who = asker(row.askedBy)}
        {#if c.column.id === 'title'}
          <!-- portal#3407: on a phone the title keeps clear of the pinned Answer column: the table's width, less that column (DataTable's
               --phone-end-w, read here so the two cannot drift), then 30px: this cell's left padding, the scroller's borders and a 12px gap. It wraps instead of being cut.
               scripts/test-waiting-on-me-layout.mjs fails if a title ends under the pinned cell. -->
          <div class="flex min-w-0 flex-col gap-0.5 max-sm:max-w-[calc(100cqw-var(--phone-end-w)-30px)]">
            {#if row.portalUrl}<a href={row.portalUrl} class="[overflow-wrap:anywhere] font-medium text-indigo-600 hover:underline dark:text-indigo-300">{row.title}</a>{:else}<span class="[overflow-wrap:anywhere] font-medium">{row.title}</span>{/if}
            {#if row.private}<span data-testid="waiting-private" class="w-fit rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800 dark:bg-violet-950 dark:text-violet-300">{t('waiting.private', 'Private')}</span>{/if}
            {#if answeredHere[row.id]}<span class="text-xs font-medium text-emerald-700 dark:text-emerald-300">{answeredMark(row.state)}</span>{/if}
            {#if stopped[row.id]}<span data-testid="waiting-stopped" class="text-xs font-medium text-amber-800 dark:text-amber-300">{t('waiting.no-longer', 'No longer waiting')}</span>{:else if refusals[row.id]}<span data-testid="waiting-not-saved" class="text-xs font-medium text-red-700 dark:text-red-300">{t('waiting.not-saved', 'Not saved')}</span>{/if}
            {#if others(row).length > 0}<span class="text-xs text-zinc-600 dark:text-zinc-400">{t('waiting.shared-with', 'Shared with {names}', { names: others(row).map(personName).join(', ') })}</span>{/if}
          </div>
        {:else if c.column.id === 'priority'}
          {#if row.priority}<span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">{PRIORITY_LABEL[row.priority] ?? row.priority}</span>{:else}<span class="text-zinc-500">—</span>{/if}
        {:else if c.column.id === 'app'}
          {#if row.app}
            <span class="flex min-w-0 max-w-full flex-col"><span class="[overflow-wrap:anywhere]">{row.app.name ?? t('waiting.app.unnamed', 'Unnamed App')}</span>{#if row.app.urn}<Urn value={row.app.urn} />{/if}</span>
          {:else if row.appId}
            <span class="text-zinc-600 dark:text-zinc-400">{t('waiting.app.other', 'Another App')}</span>
          {:else}
            <span class="text-zinc-600 dark:text-zinc-400">{t('waiting.app.none', 'No App')}</span>
          {/if}
        {:else if c.column.id === 'askedBy'}
          {#if who}<span class="[overflow-wrap:anywhere]">{who.name}</span>{:else}<span class="text-zinc-500">—</span>{/if}
        {:else if c.column.id === 'assignee'}
          {#if row.effectiveAssignee}<span class="[overflow-wrap:anywhere]">{row.effectiveAssignee.name ?? row.effectiveAssignee.handle}</span>{:else}<span class="text-zinc-500">—</span>{/if}
        {:else if c.column.id === 'asked'}
          <span class="text-zinc-600 dark:text-zinc-400">{fmtRunTime(row.askedAt)}</span>
        {:else if c.column.id === 'neededBy'}
          <span class="text-zinc-600 dark:text-zinc-400">{row.neededBy ? fmtRunTime(row.neededBy) : '—'}</span>
        {:else if c.column.id === 'recommended'}
          {#if row.recommendation}<span class="[overflow-wrap:anywhere]">{recommended(row)}</span>{:else}<span class="text-zinc-500">—</span>{/if}
        {:else if c.column.id === 'answer'}
          {#if opensPanel(row)}
            <button
              type="button"
              data-testid="waiting-answer"
              aria-label={(opens(row) ? t('waiting.open.label', 'Open: {title}', { title: row.title }) : t('waiting.answer.label', 'Answer: {title}', { title: row.title }))}
              aria-expanded={selectedId === row.id}
              data-question-id={row.id}
              onclick={() => toggle(row.id)}
              class="pointer-coarse:min-h-11 rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >{opens(row) ? t('waiting.open', 'Open') : t('waiting.answer', 'Answer')}</button>
          {:else if row.portalUrl}
            <a href={row.portalUrl} class="text-xs text-indigo-600 hover:underline dark:text-indigo-300">{t('waiting.signed', 'Answer on its page')}</a>
          {:else}
            <span class="text-xs text-zinc-600 dark:text-zinc-400">{t('waiting.signed', 'Answer on its page')}</span>
          {/if}
        {/if}
      {/snippet}
    </DataTable>
    </div>
  {/if}

  {#if selected}
    <div id="waiting-panel" data-testid="waiting-panel">
      <div class="mb-2 flex justify-end">
        <button
          type="button"
          data-testid="waiting-close"
          onclick={() => close(selected.id)}
          class="pointer-coarse:min-h-11 rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >{t('waiting.close', 'Close')}</button>
      </div>
      {#if selectedStopped}
        <!-- Not the card: its snapshot would still say "Pending" and offer controls. Nothing here says the reader may not answer. -->
        {@const refused = refusals[selected.id]}
        <section data-testid="waiting-notice" aria-labelledby="question-card-title" class="mb-4 min-w-0 rounded-lg border border-zinc-200 p-3 text-sm sm:p-4 dark:border-zinc-800">
          <h2 id="question-card-title" tabindex="-1" aria-describedby="waiting-notice-text{refused && !refused.conflict ? ' waiting-notice-refusal' : ''}" class="break-words text-base font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">{t('question.card.heading-code', 'Question {code}', { code: selected.code })}</h2>
          <p id="waiting-notice-text" class="mt-2">{t('waiting.no-longer.panel', 'No longer waiting. Open the question to see what happened.')}</p>
          {#if refused && !refused.conflict}<p id="waiting-notice-refusal" data-testid="question-error" class="mt-2 text-xs text-red-700 dark:text-red-300">{refused.error}</p>{/if}
          {#if selected.portalUrl}<p class="mt-2"><a href={selected.portalUrl} class="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center text-indigo-600 hover:underline dark:text-indigo-300">{t('waiting.open-question', 'Open the question')}</a></p>{/if}
        </section>
      {:else}
        <!-- One card per question: what was typed for one is never sent to another. -->
        {#key selected.id}
          <QuestionCard
            question={selected}
            canAct={selected.viewerMayAnswer && !selected.impersonating && selected.tier !== 'SIGNED'}
            {result}
            actionRef={selected.urn}
            withdraw={false}
            onsend={() => sending(selected.id)}
          />
        {/key}
      {/if}
    </div>
  {/if}
</div>
