<script lang="ts">
  import Breadcrumb from '$lib/components/Breadcrumb.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { fmtRunTime } from '$lib/flow/runs';
  import { tick, untrack } from 'svelte';
  import { t } from '$lib/i18n/t';
  import type { PiiRecord, RecordPage } from '$lib/pii-access/types';
  import { actorLabel, kindLabel, summary } from '$lib/pii-access/present';

  /**
   * portal#3335 — the personal-data access record: a paged, read-only log, newest first (the server's order is
   * fixed, so no sorting). Paging is by cursor ("Show older"), never a page-number footer, and it never claims
   * to be a complete audit: an entry written while pages are read can be left out.
   */
  let { data } = $props();
  // The newest page as last read: the loader's, until "Start again" reads it anew.
  let head = $state<RecordPage | null>(null);
  let extra = $state<PiiRecord[]>([]);
  let tail = $state<{ hasMore: boolean; endCursor: string | null } | null>(null);
  let pagesRead = $state(1);
  let loading = $state(false);
  let failed = $state(false);
  // "Show older" is aria-disabled while it loads, never `disabled`: a disabled button drops keyboard focus to the body.
  // Said in the live region, and where focus goes when the control that held it leaves.
  let note = $state('');
  let listEl = $state<HTMLElement>();

  const first = $derived(head ?? (data.first as RecordPage));
  const items = $derived([...first.items, ...extra]);
  const more = $derived(tail ? tail.hasMore : first.hasMore);
  const cursor = $derived(tail ? tail.endCursor : first.endCursor);
  const anyAccess = $derived(items.some((r) => r.kind === 'ACCESS'));

  let open = $state<Record<string, boolean>>({});
  // One component serves every App's record when a link hops between Apps: what was read for one is not the other's.
  let shownApp = untrack(() => data.appId);
  // Counts App changes. A read remembers it before its fetch and is dropped if it moved: an answer that lands after the
  // reader followed a link to another App's record is not that record's, and must neither show nor clear anything of it.
  let epoch = 0;
  $effect(() => {
    if (data.appId === shownApp) return;
    shownApp = data.appId;
    epoch += 1;
    head = null; extra = []; tail = null; pagesRead = 1; failed = false; note = ''; open = {}; loading = false;
  });

  async function older() {
    if (!cursor || loading) return;
    loading = true;
    failed = false;
    // Emptied first, so an equal message after an equal-size page is inserted anew and read again.
    note = '';
    const mine = epoch;
    const appId = data.appId;
    try {
      const res = await fetch(`/app/apps/${appId}/personal-data-record/page?after=${encodeURIComponent(cursor)}`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const next = (await res.json()) as RecordPage;
      if (mine !== epoch) return;
      extra = [...extra, ...next.items];
      tail = { hasMore: next.hasMore, endCursor: next.endCursor };
      pagesRead += 1;
      note = t('app.pii.record.older-added', '{n} older entries added', { n: String(next.items.length) });
      // The button goes with the last page while it holds focus: keep focus on something that stays.
      if (!next.hasMore) { await tick(); if (mine === epoch) listEl?.focus(); }
    } catch {
      if (mine === epoch) failed = true;
    } finally {
      if (mine === epoch) loading = false;
    }
  }
  async function startAgain() {
    if (loading) return;
    loading = true;
    failed = false;
    note = '';
    const mine = epoch;
    const appId = data.appId;
    try {
      const res = await fetch(`/app/apps/${appId}/personal-data-record/page`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const fresh = (await res.json()) as RecordPage;
      if (mine !== epoch) return;
      head = fresh;
      extra = [];
      tail = null;
      pagesRead = 1;
      note = t('app.pii.record.restarted', 'Started again from the newest entries');
      await tick();
      if (mine === epoch) listEl?.focus();
    } catch {
      if (mine === epoch) failed = true;
    } finally {
      if (mine === epoch) loading = false;
    }
  }

  const columns: PortalColumnDef<PiiRecord>[] = [
    { id: 'when', accessorFn: (r) => r.recordedAt, header: t('app.pii.record.col.when', 'When'), enableSorting: false, enableGlobalFilter: false, size: 190 },
    { id: 'kind', accessorFn: (r) => kindLabel(r.kind), header: t('app.pii.record.col.kind', 'Kind'), enableSorting: false, size: 150 },
    { id: 'detail', accessorFn: (r) => summary(r, data.reviewerNames), header: t('app.pii.record.col.detail', 'Detail'), enableSorting: false, size: 560 },
  ];
  const table = createSvelteTable<PiiRecord>({
    get data() { return items; },
    columns,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    // Every loaded row is shown: no page-number footer, so no page size to outgrow.
    initialState: { pagination: { pageIndex: 0, pageSize: 1_000_000 } },
  });
</script>

<svelte:head><title>{t('app.pii.record.title', 'Personal data access record')}</title></svelte:head>

<div class="min-w-0 space-y-5">
  <Breadcrumb
    items={[
      { label: t('app.pii.record.apps', 'Apps'), href: '/app/apps' },
      { label: data.appName ?? data.appId, href: `/app/apps/${data.appId}?tab=settings&section=pii-access` },
      { label: t('app.pii.record.title', 'Personal data access record') },
    ]}
  />
  <h1 class="text-2xl font-bold text-zinc-900 dark:text-white">{t('app.pii.record.title', 'Personal data access record')}</h1>
  <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('app.pii.record.notice', 'This record logs access attempts. It shows neither the outcome nor what was read.')}</p>
  {#if items.length > 0 && !anyAccess && !more}
    <p data-testid="pii-no-harness" class="text-sm text-zinc-600 dark:text-zinc-400">{t('app.pii.record.no-access', 'No agent has recorded access yet; only changes to the list and the reviewers appear here.')}</p>
  {/if}

  {#if items.length === 0}
    <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.record.empty', 'Nothing has been recorded yet.')}</p>
  {:else}
    <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.pii.record.search-scope', 'Search covers the entries loaded so far.')}</p>
    <div bind:this={listEl} tabindex="-1" class="outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" data-testid="pii-record-list">
    <DataTable
      {table}
      listKey="app-pii-access-record"
      showFooter={false}
      searchPlaceholder={t('app.pii.record.search', 'Search the record…')}
      searchAriaLabel={t('app.pii.record.search', 'Search the record…')}
    >
      {#snippet cell(cell, row)}
        {#if cell.column.id === 'when'}
          <span class="whitespace-nowrap">{fmtRunTime(row.recordedAt)}</span>
        {:else if cell.column.id === 'kind'}
          {kindLabel(row.kind)}
        {:else}
          <p class="text-sm text-zinc-900 dark:text-zinc-100">{summary(row, data.reviewerNames)}</p>
          <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{actorLabel(row.actor)}</p>
          {#if row.kind === 'LIST_CHANGE' || row.kind === 'REVIEWERS_CHANGE'}
            <button type="button" aria-label={`${open[row.id] ? t('app.pii.record.hide', 'Hide') : row.kind === 'LIST_CHANGE' ? t('app.pii.record.show-list', 'Show the list') : t('app.pii.record.show-people', 'Show the people')}, ${fmtRunTime(row.recordedAt)}`} aria-expanded={!!open[row.id]} onclick={() => (open[row.id] = !open[row.id])} class="mt-1 text-xs font-medium text-indigo-700 underline dark:text-indigo-300">
              {open[row.id] ? t('app.pii.record.hide', 'Hide') : row.kind === 'LIST_CHANGE' ? t('app.pii.record.show-list', 'Show the list') : t('app.pii.record.show-people', 'Show the people')}
            </button>
            {#if open[row.id]}
              <ul class="mt-1 space-y-0.5 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                {#if row.kind === 'LIST_CHANGE'}
                  {#each row.entries ?? [] as e}<li>{e.kind === 'PATH' ? t('app.pii.kind.path', 'Path') : t('app.pii.kind.tool', 'Tool')} {e.pattern}</li>{/each}
                {:else}
                  {#each row.reviewerUserIds ?? [] as id}<li>{data.reviewerNames[id] ?? id}</li>{:else}<li>{t('app.pii.reviewers.none', 'None')}</li>{/each}
                {/if}
              </ul>
            {/if}
          {/if}
        {/if}
      {/snippet}
    </DataTable>
    </div>
    {#if more}
      <button type="button" onclick={older} aria-disabled={loading} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 aria-disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('app.pii.record.older', 'Show older')}</button>
    {/if}
    <LiveRegion data-testid="pii-record-say">
      {#if note && !failed}<div class="text-sm text-zinc-600 dark:text-zinc-400">{note}</div>{/if}
      {#if failed}<div class="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{t('app.pii.record.older-failed', 'Older entries could not be read. Try again.')}</div>{/if}
    </LiveRegion>
    {#if pagesRead > 1}
      <p data-testid="pii-not-an-audit" class="text-sm text-zinc-600 dark:text-zinc-400">
        {t('app.pii.record.not-an-audit', 'Entries written while you read may be missing. For a full audit, start again from the top.')}
        <button type="button" onclick={startAgain} class="ml-2 font-medium text-indigo-700 underline dark:text-indigo-300">{t('app.pii.record.again', 'Start again')}</button>
      </p>
    {/if}
  {/if}
</div>
