<!--
  portal#3386: a tall DataTable with a link in the first column (pinnable) and one in a later
  column (portal#3399: and a pinnable last column with a button), for scripts/test-data-table-focus-layout.mjs. Synthetic rows only.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';

  interface Row { id: string; name: string }
  let { stickyStartColumn, stickyEndColumn, wide = false, sortButtons = false }: { stickyStartColumn?: string; stickyEndColumn?: string; wide?: boolean; sortButtons?: boolean } = $props();
  const rows: Row[] = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }));
  const columns: PortalColumnDef<Row>[] = [
    { accessorKey: 'name', header: 'Name', enableHiding: false, size: 140 },
    { accessorKey: 'id', header: 'ID', size: 140 },
    { id: 'note', header: 'Note', size: 200 },
    ...(untrack(() => wide) ? [
      { id: 'extra', header: 'Extra', size: 200 },
      { id: 'act', header: 'Act', size: 200 },
    ] : []),
  ];
  const table = createSvelteTable<Row>({
    data: rows,
    columns,
    initialState: { pagination: { pageIndex: 0, pageSize: 40 } },
  });
  let globalFilter = $state('');
</script>

<DataTable {table} listKey="test:focus" bounded {stickyStartColumn} {stickyEndColumn} {sortButtons} searchPlaceholder="Search" searchAriaLabel="Search" bind:globalFilter>
  {#snippet cell(c, row)}
    {#if c.column.id === 'note'}synthetic{:else if c.column.id === 'act'}<button type="button" data-focus="act-{row.id}">Answer</button>{:else}<a href="#{row.id}" data-focus="{c.column.id}-{row.id}" class="focus-visible:outline-2 focus-visible:outline-indigo-500">{c.column.id} {row.id}</a>{/if}
  {/snippet}
</DataTable>
