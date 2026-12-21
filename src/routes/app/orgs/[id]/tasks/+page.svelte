<script lang="ts">
  import { BRAND } from '$lib/brand';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  // "Task Nodes" — runnable nodes in the active org's memories. Uses the shared
  // DataTable chrome (search + saved-views "+ view" + Columns on one row, sticky
  // sortable/resizable header, pagination footer) — same component and layout as
  // the org memories page — instead of a bespoke table. A name click opens the
  // node via the /app/u resolver.
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import TaskExportToggle from '$lib/components/TaskExportToggle.svelte';
  import SkillBundleDownload from '$lib/components/SkillBundleDownload.svelte';
  import { taskExportSearchText, type TaskExport } from '$lib/skill-export';
  import { t } from '$lib/i18n/t';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const org = $derived(data.org);
  // portal#3455: the server pages the list, 20 tasks a page (`?page=N`). Search and sorting work on the
  // page shown, the server having no query for them here.
  const pageNo = $derived(data.page ?? 1);
  const hasMore = $derived(data.hasMore ?? false);
  const paged = $derived(pageNo > 1 || hasMore);
  const pageHref = (n: number) => (n <= 1 ? '?' : `?page=${n}`);

  interface TaskRow {
    id: string;
    memoryId: string;
    loc: string;
    name: string;
    description: string;
    urn: string;
    export: TaskExport;
  }

  // `nodeType` is intentionally absent — every row is a task, so a type chip
  // would be redundant noise.
  const rows = $derived<TaskRow[]>(
    data.tasks.map((task) => ({
      id: task.id,
      memoryId: task.memoryId,
      loc: task.loc,
      name: task.name,
      description: task.description ?? '',
      urn: task.urn,
      export: task.export,
    })),
  );

  const checkedCount = $derived(rows.filter((r) => r.export.kind === 'on').length);

  // Checked rows first when sorted ascending; the rest in a stable order.
  const EXPORT_RANK: Record<TaskExport['kind'], number> = { on: 0, divergent: 1, legacy: 2, off: 3, none: 4 };

  let globalFilter = $state('');

  const columns: PortalColumnDef<TaskRow>[] = [
    {
      // #879. The accessor is the NOTES the cell renders ("Differs per host",
      // "Claude only", and server#1296's `Unused key: "codex"`) — the only text in
      // that cell, so it is exactly what the search box can find
      // (`hrn:node:hadronmemory.com:hadron-portal:review:everything-the-cell-renders-must-be-searchable`). A bare checkbox renders no text and matches nothing.
      // Sorting is by state, not by that text.
      id: 'export',
      accessorFn: (row) => taskExportSearchText(row.export),
      header: t('tasks.column.export', 'Export'),
      size: 110,
      sortFn: (a, b) => EXPORT_RANK[a.original.export.kind] - EXPORT_RANK[b.original.export.kind],
    },
    { accessorKey: 'name', header: t('tasks.column.name', 'Name'), enableHiding: false, size: 320 }, // identity column
    { accessorKey: 'description', header: t('tasks.column.description', 'Description'), size: 520 },
  ];

  const table = createSvelteTable<TaskRow>({
    get data() {
      return rows;
    },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      get globalFilter() {
        return globalFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      globalFilter = typeof u === 'function' ? u(globalFilter) : u;
    },
    globalFilterFn: 'includesString',
    // The server pager is the only pagination (the footer is off), so one table page holds every row of a server page.
    initialState: { pagination: { pageIndex: 0, pageSize: 100 } },
  });
</script>

<svelte:head><title>Task Nodes · {org?.name ?? ''} · {BRAND}</title></svelte:head>

<div class="space-y-4">
  <div>
    <h1 class="text-lg font-semibold text-zinc-900 dark:text-white">{t('tasks.title', 'Task Nodes')}</h1>
    <p class="mt-1 text-sm text-zinc-500">
      {t('tasks.description', 'Every runnable node (a task) in this organization’s memories.')}
    </p>
  </div>

  <LiveRegion>
    {#if data.scopeIncomplete}
      <p data-testid="tasks-scope-incomplete" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
        {t('tasks.scope-incomplete', 'The organization’s system memories could not be listed, so tasks from them may be missing. Reload to try again.')}
      </p>
    {/if}
  </LiveRegion>

  {#if data.failed}
    <div class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
      {t('tasks.failed', 'Couldn’t load tasks — the node query failed. Try again shortly.')}
    </div>
  {:else if rows.length === 0 && pageNo === 1 && !hasMore}
    <div class="rounded-xl border border-zinc-200 bg-white p-12 text-center text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
      {t('tasks.empty', 'No runnable nodes in this organization’s memories.')}
    </div>
  {:else}
    {#if paged}
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <nav aria-label={t('tasks.pager.label', 'Task pages')} class="flex items-center gap-2">
          {#if pageNo > 1}
            <a href={pageHref(pageNo - 1)} class="rounded-md border border-zinc-300 px-2.5 py-1 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('tasks.pager.previous', 'Previous page')}</a>
          {/if}
          <span class="text-zinc-600 dark:text-zinc-300">{t('tasks.pager.position', 'Page {page}', { page: pageNo })}</span>
          {#if hasMore}
            <a href={pageHref(pageNo + 1)} class="rounded-md border border-zinc-300 px-2.5 py-1 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('tasks.pager.next', 'Next page')}</a>
          {/if}
        </nav>
        <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('tasks.pager.scope-note', 'Search and sorting cover this page')}</p>
      </div>
    {/if}
    {#if rows.length === 0}
      <p class="text-sm text-zinc-500">{t('tasks.pager.empty-page', 'No tasks on this page.')}</p>
    {/if}

    <SkillBundleDownload orgId={org?.id ?? ''} {checkedCount} truncated={data.truncated} shown={rows.length} />

    <DataTable
      {table}
      listKey="orgs:tasks"
      searchPlaceholder={t('tasks.search-placeholder', 'Search tasks by name or description…')}
      searchAriaLabel={t('tasks.search.aria-label', 'Search tasks')}
      showFooter={false}
      bind:globalFilter
    >
      {#snippet cell(cell, task)}
        {#if cell.column.id === 'export'}
          <TaskExportToggle nodeId={task.id} memoryId={task.memoryId} name={task.name} exportState={task.export} />
        {:else if cell.column.id === 'name'}
          <div class="min-w-0">
            <a href="/app/u/{task.urn}" class="block truncate font-semibold text-indigo-600 hover:underline dark:text-indigo-300">{task.name}</a>
            <div class="mt-0.5"><Urn value={task.urn} type="node" size={8} /></div>
          </div>
        {:else if cell.column.id === 'description'}
          <div class="line-clamp-2">{task.description || '—'}</div>
        {/if}
      {/snippet}
    </DataTable>
  {/if}
</div>
