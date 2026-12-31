<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import TabRow from '$lib/components/TabRow.svelte';
  // "Memories" for a user with no org (Holger, 2026-12-30: "My memories" moved into Memories; an org member reaches the
  // same two lists on the org Memories page). Two tabs: the caller's own (org-less, user-owned) memories, and the memories
  // other users shared with the caller via MemoryShare (#778). Both use the shared TanStack DataTable with a Type filter.
  import { untrack } from 'svelte';
  import { page } from '$app/stores';
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import ColumnValueFilter from '$lib/components/table/ColumnValueFilter.svelte';
  import SharedWithMeList from '$lib/components/SharedWithMeList.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';
  import { memoryClassLabel as classLabel } from '$lib/memory-class-label';
  import type { PageData, ActionData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const memories = $derived(data.memories ?? []);
  const loadFailed = $derived(data.loadFailed === true);
  const sharedMemories = $derived(data.sharedMemories ?? []);
  // #871: under impersonation both lists are empty BY DESIGN (see the loader).
  const impersonating = $derived(data.impersonating === true);

  // ── Tabs (ARIA tab pattern) ──────────────────────────────────────────────
  type TabId = 'mine' | 'shared';
  // A leave result (an error, or the no-JS confirm step) belongs to the shared tab.
  // The first tab only: read once, as the page mounts.
  let activeTab = $state<TabId>(untrack(() => (form && ('leaveError' in form || 'pendingLeaveId' in form) ? 'shared' : 'mine')));
  const tabs: { id: TabId; label: string }[] = [
    { id: 'mine', label: t('my-memories.tab.mine', 'My memories') },
    { id: 'shared', label: t('my-memories.tab.shared', 'Memories shared with me') },
  ];

  // ── My memories table ────────────────────────────────────────────────────
  interface MyMemoryRow { id: string; name: string; urn: string; class: string }
  const myRows = $derived<MyMemoryRow[]>(
    memories.map((m) => ({ id: m.id, name: m.name, urn: m.urn, class: m.class ?? '' })),
  );
  let mineFilter = $state('');
  const myColumns: PortalColumnDef<MyMemoryRow>[] = [
    { accessorKey: 'name', header: t('my-memories.col.name', 'Name'), enableHiding: false, size: 320 },
    { accessorKey: 'urn', header: 'URN', size: 320 },
    { accessorKey: 'class', id: 'kind', header: t('memories.col.type', 'Type'), size: 120, filterFn: 'equalsString' },
  ];
  const myTable = createSvelteTable<MyMemoryRow>({
    get data() { return myRows; },
    columns: myColumns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return mineFilter; } },
    onGlobalFilterChange: (u) => { mineFilter = typeof u === 'function' ? u(mineFilter) : u; },
    globalFilterFn: 'includesString',
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });
</script>

<svelte:head><title>{t('memories.title', 'Memories — {brand}')}</title></svelte:head>

<div class="mx-auto max-w-4xl space-y-4 py-6">
  <LiveRegion>
    {#if $page.url.searchParams.get('transferred') === '1'}
      <p class="rounded-lg border border-green-800 bg-green-950 px-4 py-3 text-sm text-green-300">{t('memory-transfer.done-other-user', 'Ownership transferred. The receiving user now has access to the memory.')}</p>
    {/if}
  </LiveRegion>
  <div class="flex items-center justify-between gap-3">
    <h1 class="text-2xl font-bold text-zinc-900 dark:text-white">{t('memories.heading', 'Memories')}</h1>
    <!-- #871: a support session is read-only server-side, so creating would
         open a form whose save cannot succeed. -->
    {#if !impersonating}
      <a
        href="/app/memories/new"
        class="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700"
      >{t('my-memories.new', 'New memory')}</a>
    {/if}
  </div>

  <!-- Tabs (ARIA tab pattern) -->
  <TabRow items={tabs} active={activeTab} label={t('my-memories.tabs-label', 'Memories')} onselect={(id) => activeTab = id as typeof activeTab}>
    {#snippet itemLabel(tab)}
      {tab.label}
      {#if tab.id === 'shared' && sharedMemories.length > 0}<span class="ml-1 rounded-full bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{sharedMemories.length}</span>{/if}
    {/snippet}
  </TabRow>

  <!-- My memories panel -->
  {#if activeTab === 'mine'}
    <div id="panel-mine" role="tabpanel" aria-labelledby="tab-mine" tabindex="0" class="space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
      {#if loadFailed}
        <div role="alert" class="rounded-xl border border-amber-300 bg-amber-50 p-6 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          {t('my-memories.load-failed', "Couldn't load your memories just now — this is a temporary error, not an empty list. Try refreshing the page.")}
        </div>
      {:else if myRows.length === 0}
        <div class="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
          {#if impersonating}
            <!-- #871: says WHY the list is empty, and promises nothing about
                 what it would hold, nor who else may access a memory
                 (hrn:node:hadronmemory.com:hadron-portal:review:diagnostic-message-must-not-guarantee). -->
            <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('my-memories.empty.support-session', 'Personal memories aren’t shown in a support session, so this list is always empty here, whether or not this account has any.')}</p>
          {:else}
            <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('my-memories.empty', "You don't have any memories yet.")}</p>
            <a href="/app/memories/new" class="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">{t('my-memories.empty-cta', 'Create your first memory')}</a>
          {/if}
        </div>
      {:else}
        <DataTable
          table={myTable}
          listKey="memories:mine"
          searchPlaceholder={t('my-memories.search', 'Search memories…')}
          searchAriaLabel={t('my-memories.search', 'Search memories…')}
          bind:globalFilter={mineFilter}
        >
          {#snippet filters()}
            <ColumnValueFilter table={myTable} columnId="kind" label={t('memories.filter.type', 'Type')} allLabel={t('memories.filter.all-types', 'All types')} optionLabel={classLabel} />
          {/snippet}
          {#snippet cell(cell, row)}
            {#if cell.column.id === 'name'}
              <a href="/app/memories/{row.id}" class="inline-block max-w-full truncate align-bottom font-medium text-indigo-600 hover:underline dark:text-indigo-300" title={row.name}>{row.name}</a>
            {:else if cell.column.id === 'urn'}
              <Urn value={row.urn} type="memory" size={10} />
            {:else if cell.column.id === 'kind'}
              <span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{classLabel(row.class)}</span>
            {/if}
          {/snippet}
        </DataTable>
      {/if}
    </div>
  {/if}

  <!-- Memories shared with me panel -->
  {#if activeTab === 'shared'}
    <div id="panel-shared" role="tabpanel" aria-labelledby="tab-shared" tabindex="0" class="space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
      <SharedWithMeList
        memories={sharedMemories}
        loadFailed={data.sharedLoadFailed === true}
        {impersonating}
        {form}
        cancelHref="/app/memories"
        listKey="memories:shared"
      />
    </div>
  {/if}
</div>
