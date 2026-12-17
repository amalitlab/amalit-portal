<!--
  portal#3415 — the deleted Apps whose personal-data access record the viewer may still read.

  The person wants to open the record of an App that is gone. A row says what the server says and no more: the
  name at deletion, the id and the deletion time. The id is shown as it is: a deleted App has no URN to copy, and a
  URN may name a newer App. Paging is by cursor ("Show more").
-->
<script lang="ts">
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import { cellText } from '$lib/empty-cell';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';
  import { tick } from 'svelte';
  import type { DeletedApp, DeletedAppsPage } from '$lib/pii-access/types';

  let { data } = $props();

  // Everything read here belongs to one load: a new load replaces it.
  const view = $derived.by(() => {
    void data;
    const state = $state({ extra: [] as DeletedApp[], tail: null as { hasMore: boolean; endCursor: string | null } | null, loading: false, failed: false, note: '' });
    return state;
  });
  const first = $derived(data.first as DeletedAppsPage | null);
  const items = $derived([...(first?.items ?? []), ...view.extra]);
  const hasMore = $derived(view.tail ? view.tail.hasMore : (first?.hasMore ?? false));
  const cursor = $derived(view.tail ? view.tail.endCursor : (first?.endCursor ?? null));
  let globalFilter = $state('');
  let tableEl = $state<HTMLElement>();

  async function more() {
    const v = view;
    if (!cursor || v.loading) return;
    v.loading = true;
    v.failed = false;
    // Emptied first, so an equal message after an equal-size page is inserted anew and read again.
    v.note = '';
    const had = items.length;
    try {
      const res = await fetch(`/app/account/deleted-apps/page?after=${encodeURIComponent(cursor)}`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const next = (await res.json()) as DeletedAppsPage;
      v.extra = [...v.extra, ...next.items];
      v.tail = { hasMore: next.hasMore, endCursor: next.endCursor };
      v.note = next.items.length === 1
        ? t('app.account.deleted-apps.added-one', '1 more App loaded')
        : t('app.account.deleted-apps.added', '{n} more Apps loaded', { n: String(next.items.length) });
      // The button goes with the last page while it holds focus: keep focus on the first new row.
      await tick();
      if (v === view) tableEl?.querySelectorAll<HTMLElement>('tbody tr a')[had]?.focus();
    } catch {
      v.failed = true;
    } finally {
      v.loading = false;
    }
  }

  const ms = (iso: string) => { const n = new Date(iso).getTime(); return Number.isNaN(n) ? null : n; };
  const when = (n: unknown) => (typeof n === 'number' ? new Date(n).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const columns: PortalColumnDef<DeletedApp>[] = [
    { accessorKey: 'name', header: t('app.account.deleted-apps.col.name', 'Name at deletion'), enableHiding: false, size: 240 },
    { accessorFn: (a) => ms(a.deletedAt), id: 'deletedAt', header: t('app.account.deleted-apps.col.deleted', 'Deleted'), size: 170 },
    { accessorKey: 'appId', header: t('app.account.deleted-apps.col.id', 'ID'), size: 280 },
  ];
  const table = createSvelteTable<DeletedApp>({
    get data() { return items; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    globalFilterFn: makeGlobalFilterFn<DeletedApp>({ deletedAt: (v) => when(v) }, {}),
    initialState: { pagination: { pageIndex: 0, pageSize: 10000 }, sorting: [{ id: 'deletedAt', desc: true }] },
  });
</script>

<section class="space-y-3" aria-labelledby="deleted-apps-title">
  <h2 id="deleted-apps-title" class="text-lg font-semibold text-zinc-900 dark:text-white">{t('app.account.deleted-apps.title', 'Deleted Apps')}</h2>
  <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('app.account.deleted-apps.intro', 'Apps that are gone but whose personal data access record you may still read: the Apps of organizations you administer or own, and Apps you owned.')}</p>

  {#if data.unavailable}
    <p class="text-sm text-zinc-600 dark:text-zinc-400" data-testid="deleted-apps-unavailable">{t('app.account.deleted-apps.impersonating', 'Deleted Apps are not available while you are signed in as someone else.')}</p>
  {:else if items.length === 0}
    <p class="text-sm text-zinc-600 dark:text-zinc-400" data-testid="deleted-apps-empty">{t('app.account.deleted-apps.empty', 'No deleted App has a personal data access record.')}</p>
  {:else}
    {#if hasMore}
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.account.deleted-apps.search-scope', 'Search covers the Apps loaded so far.')}</p>
    {/if}
    <div bind:this={tableEl}>
    <DataTable
      {table}
      listKey="account:deleted-apps"
      stickyStartColumn="name"
      showFooter={false}
      searchPlaceholder={t('app.account.deleted-apps.search', 'Search deleted Apps')}
      searchAriaLabel={t('app.account.deleted-apps.search', 'Search deleted Apps')}
      bind:globalFilter
      rowAttrs={(a) => ({ 'data-testid': 'deleted-app-row', 'data-app-id': a.appId })}
    >
      {#snippet cell(cell, a)}
        {#if cell.column.id === 'name'}
          <a href={`/app/apps/${a.appId}/personal-data-record`} class="font-medium text-indigo-700 underline [overflow-wrap:anywhere] dark:text-indigo-300">{a.name}</a>
        {:else if cell.column.id === 'deletedAt'}
          <span class="block min-w-0 max-w-full">{cellText(cell.getValue(), when)}</span>
        {:else}
          <span class="block min-w-0 max-w-full font-mono text-xs text-zinc-600 [overflow-wrap:anywhere] dark:text-zinc-400">{a.appId}</span>
        {/if}
      {/snippet}
    </DataTable>
    </div>
    <LiveRegion data-testid="deleted-apps-say">{view.note}</LiveRegion>
    {#if hasMore}
      <div class="flex items-center gap-3">
        <button type="button" aria-disabled={view.loading} onclick={more} class="rounded-lg px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40">{t('app.account.deleted-apps.more', 'Show more')}</button>
        {#if view.failed}<p role="alert" class="text-sm text-red-700 dark:text-red-300">{t('app.account.deleted-apps.more-failed', 'The next Apps could not be read.')}</p>{/if}
      </div>
    {/if}
  {/if}
</section>
