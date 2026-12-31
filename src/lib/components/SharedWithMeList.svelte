<script lang="ts">
  // "Memories shared with me" (#778): the memories other users shared with the caller via MemoryShare, with "Leave" (#649)
  // in each row's ⋯ menu. One list for the two pages that show it: /app/memories (users with no org) and the org Memories
  // page's "Shared with me" tab (Holger, 2026-12-30: My memories moved into Memories). Both routes carry the `leaveShare`
  // action ($lib/server/leave-share), and `form` is that action's result on the current page.
  import { tick } from 'svelte';
  import { enhance } from '$app/forms';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import ColumnValueFilter from '$lib/components/table/ColumnValueFilter.svelte';
  import NodeActionsMenu from '$lib/components/NodeActionsMenu.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { memoryClassLabel } from '$lib/memory-class-label';
  import { t } from '$lib/i18n/t';
  import type { SharedMemory } from '$lib/server/personal-memories';

  let {
    memories,
    loadFailed,
    impersonating,
    form,
    cancelHref,
    listKey,
  }: {
    memories: SharedMemory[];
    loadFailed: boolean;
    impersonating: boolean;
    /** The page's ActionData; only the leaveShare result fields are read. */
    form: unknown;
    /** Where the no-JS confirm step's Cancel goes: this same list. */
    cancelHref: string;
    listKey: string;
  } = $props();

  const leaveResult = $derived((form ?? null) as { leaveError?: string; pendingLeaveId?: string } | null);
  const leaveError = $derived(leaveResult?.leaveError ?? null);
  let leavingId = $state<string | null>(null);
  const leaveConfirmPrefix = t(
    'my-memories.shared.leave.confirm',
    'Remove this memory from those shared with you? You’ll lose access unless it’s shared again.',
  );
  // No-JS confirmation step: an unenhanced POST comes back with pendingLeaveId, and an explicit confirm banner renders
  // instead of anything having been deleted.
  const pendingLeaveId = $derived(leaveResult?.pendingLeaveId ?? null);
  const pendingLeaveName = $derived(
    pendingLeaveId ? (memories.find((m) => m.id === pendingLeaveId)?.name ?? '') : '',
  );
  // #1020: Leave lives in the row's ⋯ menu, so the row holds no form. One hidden form below the table carries whichever
  // row was picked.
  let leaveForm = $state<HTMLFormElement | null>(null);
  let leaveTargetId = $state('');
  async function leave(row: { id: string; name: string }) {
    if (!confirm(`${leaveConfirmPrefix}\n\n"${row.name}"`)) return;
    leaveTargetId = row.id;
    await tick();
    leaveForm?.requestSubmit();
  }

  const roleLabel = (role: 'reader' | 'writer'): string =>
    role === 'writer'
      ? t('my-memories.shared.role.writer', 'Can edit')
      : t('my-memories.shared.role.reader', 'Read only');
  const grantorLabel = (grantor: { handle: string | null; name: string | null }): string =>
    grantor.handle
      ? `@${grantor.handle}`
      : (grantor.name ?? t('my-memories.shared.grantor-unknown', 'someone'));

  interface SharedRow { id: string; name: string; urn: string; kind: string; sharedBy: string; role: 'reader' | 'writer' | '' }
  const rows = $derived<SharedRow[]>(
    memories.map((m) => ({
      id: m.id,
      name: m.name,
      urn: m.urn,
      kind: m.class ?? '',
      sharedBy: m.myShare ? grantorLabel(m.myShare.grantor) : '',
      role: m.myShare?.role ?? '',
    })),
  );
  let filter = $state('');
  const columns: PortalColumnDef<SharedRow>[] = [
    { accessorKey: 'name', header: t('my-memories.col.name', 'Name'), enableHiding: false, size: 240 },
    { accessorKey: 'urn', header: 'URN', size: 240 },
    { accessorKey: 'kind', id: 'type', header: t('memories.col.type', 'Type'), size: 110, filterFn: 'equalsString' },
    { accessorKey: 'sharedBy', id: 'sharedBy', header: t('my-memories.col.shared-by', 'Shared by'), size: 150 },
    { accessorKey: 'role', id: 'access', header: t('my-memories.col.access', 'Access'), size: 110 },
    { id: 'actions', header: t('my-memories.col.actions', 'Actions'), enableSorting: false, enableHiding: false, size: 80 },
  ];
  const table = createSvelteTable<SharedRow>({
    get data() { return rows; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return filter; } },
    onGlobalFilterChange: (u) => { filter = typeof u === 'function' ? u(filter) : u; },
    globalFilterFn: 'includesString',
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });
</script>

{#if loadFailed}
  <div role="alert" class="rounded-xl border border-amber-300 bg-amber-50 p-6 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
    {t('my-memories.shared.load-failed', "Couldn't load memories shared with you just now — this is a temporary error, not an empty list. Try refreshing the page.")}
  </div>
{:else if rows.length === 0}
  <div class="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
    {#if impersonating}
      <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('my-memories.shared.empty.support-session', 'Memories shared with this account aren’t shown in a support session, so this list is always empty here, whether or not any have been shared.')}</p>
    {:else}
      <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('my-memories.shared.empty', 'No one has shared a memory with you yet.')}</p>
    {/if}
  </div>
{:else}
  {#if leaveError}
    <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {leaveError}
    </div>
  {/if}

  <!-- No-JS confirmation step (the enhanced path confirms in the browser and never lands here). -->
  {#if pendingLeaveId}
    <div role="alert" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
      <p>
        {leaveConfirmPrefix}
        {#if pendingLeaveName}<strong class="font-semibold">{pendingLeaveName}</strong>{/if}
      </p>
      <div class="mt-3 flex items-center gap-2">
        <form method="POST" action="?/leaveShare">
          <input type="hidden" name="memoryId" value={pendingLeaveId} />
          <input type="hidden" name="confirm" value="yes" />
          <button
            type="submit"
            class="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
          >{t('my-memories.shared.leave.confirm-cta', 'Yes, leave')}</button>
        </form>
        <a
          href={cancelHref}
          class="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >{t('my-memories.shared.leave.cancel', 'Cancel')}</a>
      </div>
    </div>
  {/if}
  <DataTable
    {table}
    {listKey}
    searchPlaceholder={t('my-memories.shared.search', 'Search shared memories…')}
    searchAriaLabel={t('my-memories.shared.search', 'Search shared memories…')}
    bind:globalFilter={filter}
    srOnlyHeaders={['actions']}
  >
    {#snippet filters()}
      <ColumnValueFilter {table} columnId="type" label={t('memories.filter.type', 'Type')} allLabel={t('memories.filter.all-types', 'All types')} optionLabel={memoryClassLabel} />
    {/snippet}
    {#snippet cell(cell, row)}
      {#if cell.column.id === 'name'}
        <a href="/app/memories/{row.id}" class="inline-block max-w-full truncate align-bottom font-medium text-indigo-600 hover:underline dark:text-indigo-300" title={row.name}>{row.name}</a>
      {:else if cell.column.id === 'urn'}
        <Urn value={row.urn} type="memory" size={10} />
      {:else if cell.column.id === 'type'}
        {#if row.kind}<span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{memoryClassLabel(row.kind)}</span>{/if}
      {:else if cell.column.id === 'sharedBy'}
        <span class="text-zinc-700 dark:text-zinc-300">{row.sharedBy}</span>
      {:else if cell.column.id === 'access'}
        {#if row.role === 'reader' || row.role === 'writer'}
          <span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{roleLabel(row.role)}</span>
        {/if}
      {:else if cell.column.id === 'actions'}
        <NodeActionsMenu
          actions={[{
            id: 'leave',
            label: leavingId === row.id
              ? t('my-memories.shared.leaving', 'Leaving…')
              : t('my-memories.shared.leave', 'Leave'),
            danger: true,
          }]}
          onselect={() => leave(row)}
          label={t('my-memories.shared.actions.label', 'Actions for {name}', { name: row.name })}
          disabled={leavingId === row.id}
          fixed
          compact
        />
      {/if}
    {/snippet}
  </DataTable>
  <form
    bind:this={leaveForm}
    method="POST"
    action="?/leaveShare"
    class="hidden"
    use:enhance={({ formData }) => {
      // Confirmed in the browser by leave(): tell the server to skip its own (no-JS) confirm step.
      formData.set('confirm', 'yes');
      // Capture the id so a second, faster submit can't clear this row's in-flight flag, and always clear in finally so
      // a network error can't leave the row's menu stuck disabled.
      const id = String(formData.get('memoryId') ?? '');
      leavingId = id;
      return async ({ update }) => {
        try {
          await update();
        } finally {
          if (leavingId === id) leavingId = null;
        }
      };
    }}
  >
    <input type="hidden" name="memoryId" value={leaveTargetId} />
  </form>
{/if}
