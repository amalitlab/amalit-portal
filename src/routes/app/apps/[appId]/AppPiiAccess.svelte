<script lang="ts">
  import { enhance } from '$app/forms';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import SelectUser from '$lib/components/SelectUser.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { t } from '$lib/i18n/t';
  import { type SearchUser, searchUsersPage } from '$lib/users/search-user';
  import { MAX_LIST_ENTRIES, MAX_REVIEWERS, type ListEntry, type ListEntryKind } from '$lib/pii-access/types';
  import type { PiiAccessPanel } from '$lib/server/pii-access';

  /**
   * portal#3335 — the personal-data access list and the security reviewers, as the body of a Settings section
   * (Uma's ruling on the issue: one section, two blocks, each its own write; the record is its own page).
   * Managers edit; anyone else the list may be read to sees it read-only and no reviewers block.
   */
  let { appId, panel: initial }: { appId: string; panel: PiiAccessPanel } = $props();

  let reread = $state.raw<{ against: PiiAccessPanel; panel: PiiAccessPanel } | null>(null);
  const data = $derived(reread && reread.against === initial ? reread.panel : initial);
  const basePath = $derived(`/app/apps/${appId}`);
  const actionUrl = (name: string) => `${basePath}?tab=settings&section=pii-access&/${name}`;

  async function reload(): Promise<void> {
    const against = initial;
    const res = await fetch(`${basePath}/tab?tab=pii-access`, { headers: { accept: 'application/json' } });
    if (!res.ok) return; // a failed re-read keeps what is shown
    const next = (await res.json()) as { piiAccessPanel?: PiiAccessPanel | null };
    if (next.piiAccessPanel) reread = { against, panel: next.piiAccessPanel };
  }

  const canEdit = $derived(data.manages === 'yes' && !data.impersonating);
  const list = $derived(data.list.kind === 'ok' ? data.list.value : null);

  // ── the list form ─────────────────────────────────────────────────
  let nextKey = 0;
  type Row = ListEntry & { key: number };
  const rowsOf = (entries: ListEntry[]): Row[] => entries.map((e) => ({ ...e, key: nextKey++ }));
  let rows = $state<Row[]>([]);
  let rowsFor: string | null = null;
  // Edits stay in the form; the rows reset only when the server's list is a new revision. Saving the reviewers
  // re-reads the section, and that must not discard unsaved edits to the list.
  $effect(() => {
    const sig = list ? `${list.revision}:${JSON.stringify(list.entries)}` : null;
    if (list && rowsFor !== sig) {
      rowsFor = sig;
      rows = rowsOf(list.entries);
    }
  });
  const addRow = () => { rows.push({ kind: 'PATH', pattern: '', key: nextKey++ }); };
  const removeRow = (key: number) => { if (rows.length > 1) rows = rows.filter((r) => r.key !== key); };
  const filled = $derived(rows.filter((r) => r.pattern.trim() !== '').length);

  // ── the reviewers form ────────────────────────────────────────────
  type Person = { userId: string; name: string; urn: string | null };
  const reviewersFromServer = (): Person[] => (data.reviewers?.kind === 'ok' ? data.reviewers.value.map((r) => ({ userId: r.userId, name: r.name || r.userId, urn: null })) : []);
  let people = $state<Person[]>([]);
  let peopleFor: string | null = null;
  // The same rule for the reviewers: reset only when the server's set differs from the one last taken.
  $effect(() => {
    const sig = data.reviewers?.kind === 'ok' ? data.reviewers.value.map((r) => r.userId).sort().join(',') : null;
    if (data.reviewers && peopleFor !== sig) {
      peopleFor = sig;
      people = reviewersFromServer();
    }
  });
  let pickerOpen = $state(false);
  const onPick = (u: SearchUser) => {
    pickerOpen = false;
    if (people.length >= MAX_REVIEWERS || people.some((p) => p.userId === u.id)) return;
    people.push({ userId: u.id, name: u.handle ? `@${u.handle}` : u.githubUsername ? `@${u.githubUsername}` : (u.emailMasked ?? u.id), urn: u.urn });
  };
  const search = (q: string) => searchUsersPage(q, new Set(people.map((p) => p.userId)));

  // ── feedback, beside the block that ran ────────────────────────────
  type Say = { ok: boolean; message: string } | null;
  let listSay = $state<Say>(null);
  let reviewersSay = $state<Say>(null);
  let busy = $state<'list' | 'reviewers' | null>(null);
  function submitter(block: 'list' | 'reviewers') {
    return ({ cancel }: { cancel: () => void }) => {
      // A second press while one save runs is dropped, not sent.
      if (busy !== null) { cancel(); return; }
      busy = block;
      return async ({ result }: { result: { type: string; data?: Record<string, unknown> } }) => {
        busy = null;
        const out = (result.data?.piiAccess ?? null) as { ok: boolean; message: string } | null;
        const say: Say = out ? { ok: out.ok, message: out.message } : { ok: false, message: t('app.pii.refusal.failed', 'Saving failed. Try again.') };
        if (block === 'list') listSay = say; else reviewersSay = say;
        if (say.ok) await reload();
      };
    };
  }

  // The read-only list, for someone who may read it and not change it.
  const readColumns: PortalColumnDef<ListEntry>[] = [
    { id: 'kind', accessorFn: (r) => (r.kind === 'PATH' ? t('app.pii.kind.path', 'Path') : t('app.pii.kind.tool', 'Tool')), header: t('app.pii.col.kind', 'Kind'), size: 100 },
    { id: 'pattern', accessorFn: (r) => r.pattern, header: t('app.pii.col.pattern', 'Pattern'), size: 420 },
  ];
  let globalFilter = $state('');
  const readTable = createSvelteTable<ListEntry>({
    get data() { return list?.entries ?? []; },
    columns: readColumns,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    globalFilterFn: makeGlobalFilterFn<ListEntry>({}),
    initialState: { pagination: { pageIndex: 0, pageSize: 50 } },
  });
</script>

{#if data.list.kind === 'not-found'}
  <p data-testid="pii-not-shown" class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.not-shown', 'Not shown to you.')}</p>
{:else if data.list.kind === 'failed'}
  <p role="alert" class="text-sm text-red-700 dark:text-red-300">{t('app.pii.load-failed', 'The list could not be read. Try again in a moment.')}</p>
{:else}
  <div class="space-y-8">
    <div class="space-y-3" data-testid="pii-list-block">
      <h3 id="pii-list-heading" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('app.pii.list.heading', 'Access list')}</h3>
      {#if list && list.entries.length === 0}
        <p data-testid="pii-list-unset" class="text-sm text-zinc-600 dark:text-zinc-400">{t('app.pii.list.unset', 'No list is set, so nothing is recorded until one is set.')}</p>
      {/if}

      {#if canEdit}
        <form method="POST" aria-labelledby="pii-list-heading" action={actionUrl('setPiiAccessList')} use:enhance={submitter('list')} class="space-y-3">
          <ul class="space-y-2">
            {#each rows as row, i (row.key)}
              <li class="flex flex-wrap items-center gap-2">
                <select name="kind" bind:value={row.kind} aria-label={t('app.pii.row.kind', 'Kind, entry {n}', { n: String(i + 1) })} class="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900">
                  <option value="PATH">{t('app.pii.kind.path', 'Path')}</option>
                  <option value="TOOL">{t('app.pii.kind.tool', 'Tool')}</option>
                </select>
                <input name="pattern" bind:value={row.pattern} aria-label={t('app.pii.row.pattern', 'Pattern, entry {n}', { n: String(i + 1) })} class="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-zinc-700 dark:bg-zinc-900" />
                <button type="button" aria-label={t('app.pii.row.remove', 'Remove entry {n}', { n: String(i + 1) })} onclick={() => removeRow(row.key)} disabled={rows.length <= 1} class="rounded-lg px-2 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('app.pii.remove', 'Remove')}</button>
              </li>
            {/each}
          </ul>
          <div class="flex flex-wrap items-center gap-3">
            <button type="button" onclick={addRow} disabled={rows.length >= MAX_LIST_ENTRIES} class="rounded-lg px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40">{t('app.pii.add', 'Add entry')}</button>
            <span class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="pii-count">{t('app.pii.count', '{n} of {max}', { n: String(filled), max: String(MAX_LIST_ENTRIES) })}</span>
          </div>
          <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.list.help', 'Saving replaces the whole list. A list can be shortened but never emptied. Each save is a row of the access record, readable by managers and reviewers.')}</p>
          <button type="submit" aria-describedby={filled === 0 ? 'pii-save-why' : undefined} disabled={filled === 0} aria-disabled={busy !== null} class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 aria-disabled:opacity-50">{t('app.pii.save', 'Save')}</button>
          {#if filled === 0}<span id="pii-save-why" data-testid="pii-save-why" class="ml-2 text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.save-why', 'Add at least one entry to save.')}</span>{/if}
          <LiveRegion data-testid="pii-list-say">
            {#if listSay}<div class={listSay.ok ? 'rounded-lg border border-green-200 bg-green-50 p-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200' : 'rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'}>{listSay.message}</div>{/if}
          </LiveRegion>
        </form>
      {:else if list && list.entries.length > 0}
        <DataTable
          table={readTable}
          listKey="app-pii-access-list"
          searchPlaceholder={t('app.pii.search', 'Search the list…')}
          searchAriaLabel={t('app.pii.search', 'Search the list…')}
          bind:globalFilter
        >
          {#snippet cell(cell, row)}
            {#if cell.column.id === 'pattern'}<code class="font-mono text-sm">{row.pattern}</code>{:else}{row.kind === 'PATH' ? t('app.pii.kind.path', 'Path') : t('app.pii.kind.tool', 'Tool')}{/if}
          {/snippet}
        </DataTable>
      {/if}
    </div>

    {#if canEdit}
      <div class="space-y-3" data-testid="pii-reviewers-block">
        <h3 id="pii-reviewers-heading" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('app.pii.reviewers.heading', 'Security reviewers')}</h3>
        <form method="POST" aria-labelledby="pii-reviewers-heading" action={actionUrl('setSecurityReviewers')} use:enhance={submitter('reviewers')} class="space-y-3">
          {#if people.length === 0}
            <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.reviewers.none', 'None')}</p>
          {:else}
            <ul class="space-y-2">
              {#each people as p (p.userId)}
                <li class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <p class="break-words text-sm text-zinc-900 dark:text-zinc-100">{p.name}</p>
                    {#if p.urn}<div class="mt-1"><Urn value={p.urn} type="user" /></div>{/if}
                  </div>
                  <input type="hidden" name="userRef" value={p.userId} />
                  <button type="button" aria-label={t('app.pii.reviewer.remove', 'Remove {name}', { name: p.name })} onclick={() => { people = people.filter((x) => x.userId !== p.userId); }} class="rounded-lg px-2 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('app.pii.remove', 'Remove')}</button>
                </li>
              {/each}
            </ul>
          {/if}
          <button type="button" aria-haspopup="dialog" aria-expanded={pickerOpen} onclick={() => (pickerOpen = true)} disabled={people.length >= MAX_REVIEWERS} class="rounded-lg px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40">{t('app.pii.reviewers.add', 'Add reviewer')}</button>
          <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.reviewers.help', "Saving replaces all reviewers. Saving none names nobody. A reviewer is a member of the App's organization or, for an App a person owns, its owner or a member of the App.")}</p>
          <button type="submit" aria-disabled={busy !== null} class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 aria-disabled:opacity-50">{t('app.pii.save', 'Save')}</button>
          <LiveRegion data-testid="pii-reviewers-say">
            {#if reviewersSay}<div class={reviewersSay.ok ? 'rounded-lg border border-green-200 bg-green-50 p-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200' : 'rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'}>{reviewersSay.message}</div>{/if}
          </LiveRegion>
        </form>
        <SelectUser {search} onselect={onPick} bind:open={pickerOpen} />
      </div>
    {/if}

    {#if data.recordReadable}
      <a data-testid="pii-record-link" href={`${basePath}/personal-data-record`} class="inline-block text-sm font-medium text-indigo-700 underline dark:text-indigo-300">{t('app.pii.record.open', 'Open the access record')}</a>
    {/if}
  </div>
{/if}
