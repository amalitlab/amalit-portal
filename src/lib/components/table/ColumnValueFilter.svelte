<script lang="ts" generics="T extends RowData">
  // A one-value dropdown filter on one column of the shared grid (Holger, 2026-12-30: "a dropdown filter for memory type
  // ... makes it worth saving a view"). It sets the column's TanStack filter, so the choice rides in `columnFilters`, which
  // a saved view captures and restores like any other slice of the table's state. The column needs a filterFn that matches
  // the value this sets: `equalsString` against the row's raw value is the usual one.
  //
  // The options are the values the column actually holds, plus the one a restored view chose, so a view saved while a
  // type had rows still shows its choice (and an empty list) when none are left, rather than silently showing everything.
  import type { PortalTable } from '$lib/table/features';
  import type { RowData } from '@tanstack/table-core';

  let {
    table,
    columnId,
    label,
    allLabel,
    optionLabel = (value: string) => value,
  }: {
    table: PortalTable<T>;
    columnId: string;
    /** The control's accessible name, e.g. "Type". */
    label: string;
    /** The no-filter choice, e.g. "All types". */
    allLabel: string;
    optionLabel?: (value: string) => string;
  } = $props();

  const column = $derived(table.getColumn(columnId));
  const selected = $derived((column?.getFilterValue() as string | undefined) ?? '');
  const values = $derived.by(() => {
    const set = new Set<string>();
    for (const row of table.getCoreRowModel().rows) {
      const v = row.getValue(columnId);
      if (typeof v === 'string' && v !== '') set.add(v);
    }
    if (selected) set.add(selected);
    return [...set].sort((a, b) => optionLabel(a).localeCompare(optionLabel(b)));
  });
</script>

{#if column}
  <select
    aria-label={label}
    value={selected}
    onchange={(e) => column.setFilterValue(e.currentTarget.value || undefined)}
    data-testid="column-value-filter-{columnId}"
    class="rounded-lg border px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none {selected
      ? 'border-indigo-400 bg-indigo-50 text-indigo-900 dark:border-indigo-500 dark:bg-indigo-950 dark:text-indigo-100'
      : 'border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white'}"
  >
    <option value="">{allLabel}</option>
    {#each values as value (value)}
      <option {value}>{optionLabel(value)}</option>
    {/each}
  </select>
{/if}
