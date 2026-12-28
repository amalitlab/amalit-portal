<!--
  portal#3711: compile and approve boot prompts in bulk.

  One list of every compiled boot prompt the person manages (an Agent's own, an App's install of an Agent, a customised worker's).
  Select rows, Compile them (a compile approves nothing and changes nothing that is served), then Review: one page with the text of
  every selected prompt against its last approved revision, and one Approve. A person approves as themselves; this page never
  approves for an agent. Approving does not sign: where signing is on, each approved prompt has its own "Request signature" that
  opens the server's own page.

  The review is not a table: it is a diff per prompt, which is not tabular data (the list above it is the DataTable).

  portal#3730: where the server offers it, a "Changed since the last compile" column, and a Parts view for one prompt. The parts are
  not a table either: they are a tree (a part sits under the part that includes it), so they are a nested list.
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import { BRAND } from '$lib/brand';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { cellText, cellTitle } from '$lib/empty-cell';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { APPROVAL_LABELS, PART_CHANGE_LABELS, partKindLabel, partTree, type BulkRow, type PartChange, type PartNode, type PartsView, type RowOutcome } from '$lib/boot-bulk';
  import { t } from '$lib/i18n/t';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const rows = $derived(data.rows as BulkRow[]);
  const offered = $derived(rows.filter((r) => !r.leftOut && r.compiled));
  let selected = $state<string[]>([]);
  let globalFilter = $state('');
  let busy = $state(false);

  // Only an offered row can be selected, and a row that left the list drops out of the selection.
  const picked = $derived(selected.filter((k) => offered.some((r) => r.key === k)));
  const outcomes = $derived(new Map<string, RowOutcome>((((form as { outcomes?: RowOutcome[] } | null)?.outcomes) ?? []).map((o) => [o.key, o])));
  const review = $derived((form as { review?: ReviewItem[] } | null)?.review ?? null);
  const error = $derived((form as { error?: string } | null)?.error ?? null);

  // portal#3730. No column where the server does not offer the read. A prompt the server said nothing about has no value (blank).
  const changesServed = $derived((data as { changesServed?: boolean }).changesServed === true);
  const changes = $derived(((data as { changes?: Record<string, PartChange> }).changes ?? {}) as Record<string, PartChange>);
  // A row left out is not asked about, so it has no value even if an entry for its id were present.
  const changeOf = (r: BulkRow): PartChange | null => (r.compiled && !r.leftOut ? (changes[r.compiled.id] ?? null) : null);
  const partsAnswer = $derived((form as { parts?: PartsView } | null)?.parts ?? null);
  // Raw on purpose: a deep $state would store a proxy of the answer, which never equals the answer it was copied from.
  let closedParts = $state.raw<PartsView | null>(null);
  const partsView = $derived(partsAnswer && partsAnswer !== closedParts ? partsAnswer : null);
  const partsOwner = $derived(partsView ? rows.find((r) => r.compiled?.id === partsView.nodeId) ?? null : null);
  let partsHeading = $state<HTMLElement | null>(null);
  // The view opens above the list, so focus goes to its heading: that is what announces it, and it keeps a keyboard user from searching for it.
  $effect(() => { if (partsView && partsHeading) partsHeading.focus(); });

  interface ReviewItem {
    key: string; nodeId: string; kind: string; revision: number; approvedRevision: number | null; beforeUnreadable: boolean;
    agent: { name: string; urn: string | null }; app: { name: string; urn: string | null } | null; worker: { name: string; urn: string | null } | null;
    compiledUrn: string | null; text: string;
    diff: { state: 'diff'; changed: boolean; lines: Array<{ kind: 'same' | 'added' | 'removed'; text: string }> } | { state: 'unavailable' } | { state: 'too-large' } | null;
  }

  const kindLabel = (r: { kind: string }) => (r.kind === 'agent' ? t('boot.bulk.kind.agent', 'Agent') : r.kind === 'app' ? t('boot.bulk.kind.app', 'App install') : t('boot.bulk.kind.worker', 'Worker'));
  const nameOf = (r: { agent: { name: string }; app: { name: string } | null; worker: { name: string } | null }) => r.worker?.name ?? r.agent.name;
  /** The name with its role and App in words: an Agent's own prompt and an App's install of it must not read alike. */
  const whoOf = (r: { kind: string; agent: { name: string }; app: { name: string } | null; worker: { name: string } | null }): string =>
    r.app ? t('boot.bulk.who.app', '{name} ({role}, {app})', { name: nameOf(r), role: kindLabel(r), app: r.app.name }) : t('boot.bulk.who', '{name} ({role})', { name: nameOf(r), role: kindLabel(r) });
  const whoOfKey = (key: string): string => {
    const r = rows.find((x) => x.key === key);
    return r ? whoOf(r) : t('boot.bulk.who.gone', 'A prompt no longer listed');
  };
  // One whole text per state, so a translation can put the number where its language wants it.
  const STATE_COUNT: Record<RowOutcome['state'], (n: number) => string> = {
    built: (n) => t('boot.bulk.sum.built', '{n} built', { n }),
    'no-change': (n) => t('boot.bulk.sum.no-change', '{n} no change', { n }),
    approved: (n) => t('boot.bulk.sum.approved', '{n} approved', { n }),
    refused: (n) => t('boot.bulk.sum.refused', '{n} refused', { n }),
    skipped: (n) => t('boot.bulk.sum.skipped', '{n} skipped', { n }),
    changed: (n) => t('boot.bulk.sum.changed', '{n} changed after review', { n }),
    unconfirmed: (n) => t('boot.bulk.sum.unconfirmed', '{n} not confirmed', { n }),
    unread: (n) => t('boot.bulk.sum.unread', '{n} not read', { n }),
  };
  const summaryLine = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const o of outcomes.values()) counts.set(o.state, (counts.get(o.state) ?? 0) + 1);
    const parts = [...counts].map(([st, n]) => (STATE_COUNT[st as RowOutcome['state']] ?? ((k: number) => t('boot.bulk.sum.other', '{n} other', { n: k })))(n));
    return t('boot.bulk.sum.line', '{n} answered: {counts}', { n: outcomes.size, counts: parts.join(', ') });
  });
  const resultText = (r: BulkRow): string => outcomes.get(r.key)?.text ?? '';

  // The server refuses more than `maxSelected` rows in one request, so the page never builds one: the rest stay in the list.
  let capped = $state(false);
  function toggle(key: string, on: boolean) {
    if (!on) {
      selected = selected.filter((k) => k !== key);
      capped = false;
    } else if (selected.includes(key)) {
      // already selected
    } else if (selected.length >= data.maxSelected) {
      capped = true; // not taken: the note says so
    } else {
      selected = [...selected, key];
      capped = false;
    }
  }
  /** The rows the search shows now, across every page of the table, in the table's own order. */
  const shownRows = (): BulkRow[] => table.getFilteredRowModel().rows.map((r) => r.original);
  const shownKeys = (): Set<string> => new Set(shownRows().map((r) => r.key));
  const selectNotApproved = () => {
    const eligible = new Set(offered.filter((r) => r.compiled!.approval !== 'approved').map((r) => r.key));
    const shown = shownRows().filter((r) => eligible.has(r.key)).map((r) => r.key);
    // What the search hides stays picked; the shown rows are added after it, up to the most one request may carry.
    const hidden = picked.filter((k) => !shownKeys().has(k));
    const all = [...hidden, ...shown.filter((k) => !hidden.includes(k))];
    capped = all.length > data.maxSelected;
    selected = all.slice(0, data.maxSelected);
  };
  const clearSelection = () => { selected = []; capped = false; };
  // A pick the search hides stays picked, and is counted, so it is never acted on unseen.
  const hiddenPicks = $derived.by(() => {
    globalFilter; // re-run when the search changes
    const shown = shownKeys();
    return picked.filter((k) => !shown.has(k)).length;
  });

  // The review's own opt-out: every prompt starts ticked, and an unticked one is not sent.
  let optedOut = $state<string[]>([]);
  $effect(() => { review; optedOut = []; });
  const approveCount = $derived((review?.length ?? 0) - optedOut.length);

  const baseColumns: PortalColumnDef<BulkRow>[] = [
    { id: 'select', accessorFn: () => '', header: t('boot.bulk.col.select', 'Select'), enableSorting: false, enableHiding: false, size: 70 },
    { id: 'prompt', accessorFn: (r) => nameOf(r), header: t('boot.bulk.col.prompt', 'Prompt'), enableHiding: false, size: 300 },
    { id: 'role', accessorFn: (r) => kindLabel(r), header: t('boot.bulk.col.role', 'Role'), size: 110 },
    { id: 'revision', accessorFn: (r) => r.compiled?.revision ?? 0, header: t('boot.bulk.col.revision', 'Revision'), size: 80 },
    { id: 'state', accessorFn: (r) => (r.compiled ? APPROVAL_LABELS[r.compiled.approval]() : ''), header: t('boot.bulk.col.state', 'Approval'), size: 170 },
    { id: 'served', accessorFn: (r) => (r.serve?.served ? `r${r.serve.served.servedRevSeq}` : r.serve?.refusal ? t('boot.bulk.serve.refused', 'Refused') : ''), header: t('boot.bulk.col.served', 'Served now'), size: 100 },
    { id: 'result', accessorFn: (r) => resultText(r), header: t('boot.bulk.col.result', 'Result'), enableSorting: false, size: 320 },
  ];

  const changedColumn: PortalColumnDef<BulkRow> = {
    id: 'changed',
    accessorFn: (r) => { const c = changeOf(r); return c ? PART_CHANGE_LABELS[c]() : ''; },
    // Short on purpose: the table's headers truncate, and the line under the lead says what it is since.
    header: t('boot.bulk.col.changed', 'Changed'),
    size: 110,
  };
  // The column sits beside the approval state it qualifies, and exists only where the server offers the read.
  const columns = $derived.by(() => {
    if (!changesServed) return baseColumns;
    const at = baseColumns.findIndex((c) => c.id === 'state') + 1;
    return [...baseColumns.slice(0, at), changedColumn, ...baseColumns.slice(at)];
  });

  const table = createSvelteTable<BulkRow>({
    get data() { return rows; },
    get columns() { return columns; },
    getRowId: (r) => r.key,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    initialState: { pagination: { pageIndex: 0, pageSize: 25 } },
  });

  const signedOf = (r: BulkRow) => (r.compiled ? (data.signedNodes as Record<string, boolean>)[r.compiled.id] : undefined);
</script>

<svelte:head><title>{t('boot.bulk.title', 'Boot prompts')} · {BRAND}</title></svelte:head>

<div class="space-y-6">
  <header class="space-y-1">
    <h1 class="text-xl font-semibold text-zinc-900 dark:text-zinc-100" id="boot-bulk-title">{t('boot.bulk.title', 'Boot prompts')}</h1>
    <p class="max-w-3xl text-sm text-zinc-500 dark:text-zinc-400">
      {t('boot.bulk.lead', 'The compiled boot prompts of the Agents, App installs and workers you manage. Compiling approves nothing and changes nothing that is served. You approve each prompt yourself, as yourself.')}
    </p>
    {#if changesServed}
      <p class="max-w-3xl text-sm text-zinc-500 dark:text-zinc-400" data-testid="boot-bulk-changed-help">
        {t('boot.bulk.changed-help', 'Changed since the last compile means a compile now would take another revision of the source or of an included rule. Unknown means the page could not tell, and is never unchanged. A blank means there is no answer: the server said nothing about that prompt, or the row is left out.')}
      </p>
    {/if}
  </header>

  <LiveRegion data-testid="boot-bulk-status">
    {#if error}
      <div class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200" data-testid="boot-bulk-error">{error}</div>
    {/if}
    {#if outcomes.size > 0}
      <!-- A live region announces what changes in it. The count line is the announcement; the list under it (outside the region) is for reading. -->
      <p class="font-medium text-zinc-900 dark:text-zinc-100" data-testid="boot-bulk-summary-line">{summaryLine}</p>
    {/if}
    {#if !data.complete}
      <div class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="boot-bulk-incomplete">
        {t('boot.bulk.incomplete', 'Some prompts could not be read, so this list may be short. Reload the page to try again.')}
      </div>
    {/if}
  </LiveRegion>

  {#if outcomes.size > 0}
    <!-- portal#3711 (QA): every row's answer, by name with its role and App, in view on a narrow screen where the Result column is not. -->
    <div class="rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200" data-testid="boot-bulk-summary">
      <ul class="space-y-1">
        {#each [...outcomes.values()] as o (o.key)}
          <li data-testid="boot-bulk-summary-item" data-state={o.state}><span class="font-medium">{whoOfKey(o.key)}</span>: {o.text}</li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if review}
    <section class="space-y-4" aria-labelledby="boot-bulk-review-title" data-testid="boot-bulk-review">
      <h2 class="text-base font-semibold text-zinc-900 dark:text-zinc-100" id="boot-bulk-review-title">{t('boot.bulk.review.title', 'Review before approving')}</h2>
      {#if review.length === 0}
        <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('boot.bulk.review.empty', 'None of the selected prompts has something to approve.')}</p>
      {:else}
        <form method="POST" action="?/approve" class="space-y-4" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
          {#each review as item (item.key)}
            <article class="space-y-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-testid="boot-bulk-review-item" data-key={item.key}>
              <div>
                <div class="font-medium text-zinc-900 dark:text-zinc-100">{nameOf(item)}</div>
                <div class="text-xs text-zinc-500 dark:text-zinc-400" data-testid="boot-bulk-review-role">{kindLabel(item)}{#if item.app}{' · '}{item.app.name}{/if}</div>
                {#if item.compiledUrn}<Urn value={item.compiledUrn} />{/if}
              </div>
              <p class="text-xs text-zinc-500 dark:text-zinc-400">
                {#if item.approvedRevision === null}
                  {t('boot.bulk.review.never', 'Never approved. Revision {n} in full:', { n: item.revision })}
                {:else}
                  {t('boot.bulk.review.against', 'Revision {n} against the approved revision {m}:', { n: item.revision, m: item.approvedRevision })}
                {/if}
              </p>
              {#if item.diff?.state === 'diff' && item.diff.changed}
                <pre class="max-h-96 overflow-auto rounded bg-zinc-50 p-3 text-xs dark:bg-zinc-900" data-testid="boot-bulk-diff">{#each item.diff.lines as l}<span class={l.kind === 'added' ? 'block bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200' : l.kind === 'removed' ? 'block bg-red-100 text-red-900 line-through dark:bg-red-950 dark:text-red-200' : 'block text-zinc-700 dark:text-zinc-300'}>{l.kind === 'added' ? '+ ' : l.kind === 'removed' ? '− ' : '  '}{l.text}</span>{/each}</pre>
              {:else if item.diff?.state === 'diff'}
                <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('boot.bulk.review.same-text', 'The text is the same as the approved revision.')}</p>
              {:else if item.diff?.state === 'too-large'}
                <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('boot.bulk.review.too-large', 'Too large to compare here. The full current text follows.')}</p>
                <pre class="max-h-96 overflow-auto rounded bg-zinc-50 p-3 text-xs dark:bg-zinc-900">{item.text}</pre>
              {:else}
                {#if item.beforeUnreadable || item.diff?.state === 'unavailable'}
                  <p class="text-sm text-zinc-600 dark:text-zinc-300">{t('boot.bulk.review.no-baseline', 'The approved text could not be read, so there is nothing to compare. The full current text follows.')}</p>
                {/if}
                <pre class="max-h-96 overflow-auto rounded bg-zinc-50 p-3 text-xs dark:bg-zinc-900" data-testid="boot-bulk-text">{item.text}</pre>
              {/if}
              <label class="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  name="pick"
                  class="h-4 w-4"
                  value={`${item.key}|${item.nodeId}|${item.revision}`}
                  checked={!optedOut.includes(item.key)}
                  onchange={(e) => { optedOut = e.currentTarget.checked ? optedOut.filter((k) => k !== item.key) : [...optedOut, item.key]; }}
                />
                {t('boot.bulk.review.include', 'Approve this one')}
              </label>
            </article>
          {/each}
          <div class="flex gap-3">
            <button type="submit" disabled={busy || approveCount === 0} class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50" data-testid="boot-bulk-approve">{t('boot.bulk.approve', 'Approve {n}', { n: approveCount })}</button>
            <a href="/app/boot-prompts" class="rounded-lg px-4 py-2 text-sm text-zinc-700 underline dark:text-zinc-300">{t('boot.bulk.cancel', 'Cancel')}</a>
          </div>
        </form>
      {/if}
    </section>
  {/if}

  {#if partsView}
    <section class="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" aria-labelledby="boot-bulk-parts-title" data-testid="boot-bulk-parts">
      <h2 class="text-base font-semibold text-zinc-900 outline-none dark:text-zinc-100" id="boot-bulk-parts-title" tabindex="-1" bind:this={partsHeading}>
        {partsOwner ? t('boot.bulk.parts.title', 'Parts of {name}', { name: whoOf(partsOwner) }) : t('boot.bulk.parts.title.none', 'Parts of the prompt')}
      </h2>
      {#if partsView.state === 'parts'}
        <p class="text-sm text-zinc-600 dark:text-zinc-300" data-testid="boot-bulk-parts-summary">
          {partsView.revNo === null
            ? t('boot.bulk.parts.summary.no-revision', '{state}. No compile revision is recorded.', { state: PART_CHANGE_LABELS[partsView.change]() })
            : t('boot.bulk.parts.summary', '{state}, as of the last compile, revision {n}.', { state: PART_CHANGE_LABELS[partsView.change](), n: partsView.revNo })}
        </p>
        {#if partsView.parts.length === 0}
          <p class="text-sm text-zinc-600 dark:text-zinc-300" data-testid="boot-bulk-parts-empty">
            {partsView.change === 'unknown'
              ? t('boot.bulk.parts.empty.unknown', 'There is no usable compile record for this prompt, so there are no parts to show.')
              : t('boot.bulk.parts.empty', 'The last compile recorded no parts.')}
          </p>
        {:else}
          {@render tree(partTree(partsView.parts))}
        {/if}
      {:else if partsView.state === 'none'}
        <p class="text-sm text-zinc-600 dark:text-zinc-300" data-testid="boot-bulk-parts-none">{t('boot.bulk.parts.none', 'The server has no parts to show for this prompt.')}</p>
      {:else if partsView.state === 'too-large'}
        <p class="text-sm text-zinc-600 dark:text-zinc-300" data-testid="boot-bulk-parts-too-large">{t('boot.bulk.parts.too-large', 'This prompt has too many parts to list here.')}</p>
      {:else}
        <p class="text-sm text-zinc-600 dark:text-zinc-300" data-testid="boot-bulk-parts-failed">{t('boot.bulk.parts.failed', 'The parts could not be read. Try again in a moment.')}</p>
      {/if}
      {#if partsView.state === 'parts' && !partsView.namesComplete}
        <p class="text-sm text-zinc-600 dark:text-zinc-300" data-testid="boot-bulk-parts-names-incomplete">{t('boot.bulk.parts.names-incomplete', 'Some names could not be read just now, so some parts show as not named. Open the parts again to try once more.')}</p>
      {/if}
      <button type="button" onclick={() => { closedParts = partsAnswer; }} class="rounded-lg px-3 py-1.5 text-sm text-zinc-700 underline dark:text-zinc-300" data-testid="boot-bulk-parts-close">{t('boot.bulk.parts.close', 'Close')}</button>
    </section>
  {/if}

  <section class="space-y-3" aria-labelledby="boot-bulk-title">
    {#if rows.length === 0}
      {#if data.complete}
        <p class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="boot-bulk-empty">{t('boot.bulk.empty', 'You manage no compiled boot prompts.')}</p>
      {/if}
    {:else}
      <form method="POST" class="flex flex-wrap items-center gap-2" use:enhance={() => { busy = true; return async ({ update }) => { await update({ reset: false }); busy = false; }; }}>
        {#each picked as k (k)}<input type="hidden" name="key" value={k} />{/each}
        <button type="submit" formaction="?/compile" disabled={busy || picked.length === 0} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900" data-testid="boot-bulk-compile">{t('boot.bulk.compile', 'Compile')}</button>
        <button type="submit" formaction="?/review" disabled={busy || picked.length === 0} class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50" data-testid="boot-bulk-review-button">{t('boot.bulk.review', 'Review')}</button>
        <button type="button" onclick={selectNotApproved} class="rounded-lg px-3 py-1.5 text-sm text-zinc-700 underline dark:text-zinc-300" data-testid="boot-bulk-select-unapproved">{t('boot.bulk.select-unapproved', 'Select all not approved')}</button>
        <button type="button" onclick={clearSelection} disabled={picked.length === 0} class="rounded-lg px-3 py-1.5 text-sm text-zinc-700 underline disabled:opacity-50 dark:text-zinc-300">{t('boot.bulk.clear', 'Clear')}</button>
        <span class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="boot-bulk-count">{hiddenPicks > 0 ? t('boot.bulk.selected-hidden', '{n} selected, {m} not shown by the search', { n: picked.length, m: hiddenPicks }) : t('boot.bulk.selected', '{n} selected', { n: picked.length })}</span>
        {#if capped}<span class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="boot-bulk-capped">{t('boot.bulk.capped', 'Only the first {n} are selected. The rest stay in the list.', { n: data.maxSelected })}</span>{/if}
      </form>

      <DataTable
        {table}
        listKey="boot-prompts:bulk"
        labelledBy="boot-bulk-title"
        searchPlaceholder={t('boot.bulk.search', 'Search by name, role or approval')}
        searchAriaLabel={t('boot.bulk.search', 'Search by name, role or approval')}
        bind:globalFilter
        rowAttrs={(r) => ({ 'data-testid': 'boot-bulk-row', 'data-key': r.key })}
      >
        {#snippet cell(cell, r)}
          {#if cell.column.id === 'select'}
            {#if r.leftOut}
              <span class="text-xs text-zinc-500 dark:text-zinc-400">—</span>
            {:else}
              <input
                type="checkbox"
                class="h-4 w-4"
                checked={picked.includes(r.key)}
                onchange={(e) => toggle(r.key, e.currentTarget.checked)}
                aria-label={t('boot.bulk.select-row', 'Select {name}', { name: nameOf(r) })}
                data-testid="boot-bulk-select"
              />
            {/if}
          {:else if cell.column.id === 'prompt'}
            <div class="truncate font-medium">{nameOf(r)}</div>
            {#if r.worker}<div class="truncate text-xs text-zinc-500 dark:text-zinc-400">{r.agent.name}</div>{/if}
            <div class="truncate text-xs text-zinc-500 md:hidden dark:text-zinc-400" data-testid="boot-bulk-row-role">{kindLabel(r)}{#if r.app}{' · '}{r.app.name}{/if}</div>
            {#if changesServed && changeOf(r)}
              <!-- portal#3730 (UX): below md the table shows only Select and Prompt, so the value and the Parts button ride in the Prompt cell, as the role does. -->
              <div class="mt-0.5 md:hidden">{@render changedValue(r, true)}</div>
            {/if}
            {#if (r.worker ?? r.app ?? r.agent).urn}<Urn value={(r.worker ?? r.app ?? r.agent).urn!} compact />{/if}
          {:else if cell.column.id === 'state'}
            <div>{r.compiled ? APPROVAL_LABELS[r.compiled.approval]() : ''}</div>
            {#if data.signing && r.compiled?.approval === 'approved' && signedOf(r) === false}
              <div class="text-xs text-amber-900 dark:text-amber-200" data-testid="boot-bulk-unsigned">{t('boot.bulk.unsigned', 'Approved, not signed: not served until signed.')}</div>
              <form method="POST" action="?/sign">
                <input type="hidden" name="key" value={r.key} />
                <input type="hidden" name="nodeId" value={r.compiled.id} />
                <input type="hidden" name="revision" value={r.compiled.revision} />
                <button type="submit" class="text-xs text-indigo-600 underline dark:text-indigo-400">{t('boot.bulk.sign', 'Request signature')}</button>
              </form>
            {/if}
          {:else if cell.column.id === 'changed'}
            {@render changedValue(r, false)}
          {:else if cell.column.id === 'result'}
            {#if r.leftOut}
              <span class="text-xs text-zinc-600 dark:text-zinc-300">{r.leftOut === 'pointer-shared' ? t('boot.bulk.skipped.shared', 'Left out: it shares its prompt with another row. Compile it from its own page.') : t('boot.bulk.skipped.left-out', 'Left out: its pointer names another node. Compile it from its own page.')}</span>
            {:else if outcomes.get(r.key)}
              <span class="text-xs" data-testid="boot-bulk-result" data-state={outcomes.get(r.key)!.state}>{outcomes.get(r.key)!.text}</span>
            {/if}
          {:else}
            <div class="truncate" title={cellTitle(cell.getValue())}>{cellText(cell.getValue())}</div>
          {/if}
        {/snippet}
      </DataTable>
    {/if}
  </section>
</div>

{#snippet tree(nodes: PartNode[])}
  <ul class="space-y-2" data-testid="boot-bulk-parts-tree">
    {#each nodes as n (n.part)}
      <li data-testid="boot-bulk-part" data-change={n.part.change}>
        <div class="flex flex-wrap items-baseline gap-x-2 text-sm text-zinc-800 dark:text-zinc-200">
          <span class="font-medium">{partKindLabel(n.part.kind)}</span>
          <span aria-hidden="true" class="text-zinc-400 dark:text-zinc-500">·</span>
          <span>{n.part.node ? n.part.node.loc : t('boot.bulk.parts.unnamed', 'Not named here')}</span>
          {#if n.part.revNo !== null}
            <span aria-hidden="true" class="text-zinc-400 dark:text-zinc-500">·</span>
            <span class="text-zinc-500 dark:text-zinc-400">{t('boot.bulk.parts.revision', 'revision {n}', { n: n.part.revNo })}</span>
          {/if}
          <span aria-hidden="true" class="text-zinc-400 dark:text-zinc-500">·</span>
          <span class={n.part.change === 'changed' ? 'font-medium text-amber-900 dark:text-amber-200' : ''} data-testid="boot-bulk-part-change">{PART_CHANGE_LABELS[n.part.change]()}</span>
        </div>
        {#if n.part.node?.urn}<Urn value={n.part.node.urn} compact />{/if}
        {#if n.children.length > 0}<div class="ml-4 mt-2 border-l border-zinc-200 pl-3 dark:border-zinc-800">{@render tree(n.children)}</div>{/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet changedValue(r: BulkRow, phone: boolean)}
  {@const c = changeOf(r)}
  {#if c}
    <div class={phone ? 'flex flex-wrap items-center gap-x-2 text-xs' : ''}>
      <span class={c === 'changed' ? 'font-medium text-amber-900 dark:text-amber-200' : ''} data-testid={phone ? 'boot-bulk-row-changed' : 'boot-bulk-changed'} data-change={c}>{PART_CHANGE_LABELS[c]()}</span>
      <form method="POST" action="?/parts" use:enhance={() => async ({ update }) => { await update({ reset: false, invalidateAll: false }); }}>
        <input type="hidden" name="nodeId" value={r.compiled!.id} />
        <button type="submit" class="text-xs text-indigo-600 underline dark:text-indigo-400" data-testid="boot-bulk-parts-open" aria-label={t('boot.bulk.parts.open-for', 'Parts of {name}', { name: nameOf(r) })}>{t('boot.bulk.parts.open', 'Parts')}</button>
      </form>
    </div>
  {/if}
{/snippet}
