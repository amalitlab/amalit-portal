<!--
  portal#3386: a tall DataTable with a link in the first column (pinnable) and one in a later
  column, for scripts/test-data-table-focus-layout.mjs. Synthetic rows only.
-->
<script lang="ts">
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';

  interface Row { id: string; name: string }
  let { stickyStartColumn, sortButtons = false }: { stickyStartColumn?: string; sortButtons?: boolean } = $props();
  const rows: Row[] = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }));
  const columns: PortalColumnDef<Row>[] = [
    { accessorKey: 'name', header: 'Name', enableHiding: false, size: 140 },
    { accessorKey: 'id', header: 'ID', size: 140 },
    { id: 'note', header: 'Note', size: 200 },
  ];
  const table = createSvelteTable<Row>({
    data: rows,
    columns,
    initialState: { pagination: { pageIndex: 0, pageSize: 40 } },
  });
  let globalFilter = $state('');
</script>

<DataTable {table} listKey="test:focus" bounded {stickyStartColumn} {sortButtons} searchPlaceholder="Search" searchAriaLabel="Search" bind:globalFilter>
  {#snippet cell(c, row)}
    {#if c.column.id === 'note'}synthetic{:else}<a href="#{row.id}" data-focus="{c.column.id}-{row.id}" class="focus-visible:outline-2 focus-visible:outline-indigo-500">{c.column.id} {row.id}</a>{/if}
  {/snippet}
</DataTable>
