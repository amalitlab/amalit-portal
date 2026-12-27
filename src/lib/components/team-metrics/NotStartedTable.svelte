<!-- amalit-portal#3321 — projects not started: pending projects with open assigned work, apart from the started ones. A DataTable, one row per project; the age is the server's `ageSeconds` as of `asOf`. -->
<script lang="ts">
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import { t } from '$lib/i18n/t';
  import { formatAge } from '$lib/team-metrics/format';
  import ProjectName from './ProjectName.svelte';
  import type { MetricsProjectsNotStarted } from '$lib/team-metrics/types';

  type Row = MetricsProjectsNotStarted['items'][number] & { projectName: string };

  let { items, appId }: { items: MetricsProjectsNotStarted['items']; appId: string } = $props();

  const rows: Row[] = $derived(items.map((i) => ({ ...i, projectName: i.project.title ?? i.project.handle })));

  let globalFilter = $state('');
  const columns: PortalColumnDef<Row>[] = [
    { accessorKey: 'projectName', header: t('team-metrics.col.project', 'Project'), enableHiding: false, size: 360 },
    { accessorKey: 'ageSeconds', header: t('team-metrics.col.age', 'Age'), size: 160 },
  ];
  const table = createSvelteTable<Row>({
    get data() { return rows; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    globalFilterFn: makeGlobalFilterFn<Row>({}, { projectName: (r) => r.project.handle }),
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });
</script>

<DataTable
  {table}
  listKey="app:team-metrics:projects-not-started"
  bind:globalFilter
  contentHeight
  showPageSize={false}
  fitOnPhone
  searchPlaceholder={t('team-metrics.notstarted.search', 'Search projects…')}
  searchAriaLabel={t('team-metrics.notstarted.search.aria', 'Search projects not started')}
  rowAttrs={() => ({ 'data-testid': 'metrics-notstarted-row' })}
>
  {#snippet cell(c, row)}
    {#if c.column.id === 'projectName'}
      <ProjectName project={row.project} {appId} />
    {:else if c.column.id === 'ageSeconds'}
      <span class="text-sm tabular-nums" data-testid="metrics-notstarted-age">{formatAge(row.ageSeconds)}</span>
    {/if}
  {/snippet}
</DataTable>
