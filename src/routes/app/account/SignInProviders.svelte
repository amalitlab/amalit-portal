<script lang="ts">
  // amalit-portal#3700: the sign-in providers a person can use, and which are connected. Everything shown is the server's answer
  // (`mySignIns`, amalit-server#9061): the portal counts nothing, so Disconnect's state and its reason are the server's.
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { t } from '$lib/i18n/t';
  import { addedText, providerLabel, signInRows, type MySignIns, type SignInRow } from '$lib/sign-ins/providers';

  let { mine }: { mine: MySignIns } = $props();
  const rows = $derived(signInRows(mine));

  const columns: PortalColumnDef<SignInRow>[] = [
    { id: 'provider', accessorFn: (r) => providerLabel(r.provider), header: t('account.sign-ins.col.provider', 'Provider'), size: 160 },
    { id: 'status', accessorFn: (r) => (r.connected ? t('account.sign-ins.connected', 'Connected') : t('account.sign-ins.not-connected', 'Not connected')), header: t('account.sign-ins.col.status', 'Status'), size: 260 },
    { id: 'action', accessorFn: (r) => r.provider, header: t('account.sign-ins.col.action', 'Action'), size: 300, enableSorting: false },
  ];
  let globalFilter = $state('');
  const table = createSvelteTable<SignInRow>({
    get data() { return rows; },
    columns,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    globalFilterFn: makeGlobalFilterFn<SignInRow>({}),
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });
</script>

<section data-testid="sign-in-providers">
  <h2 id="sign-in-providers-title" class="mb-1 font-semibold text-zinc-900 dark:text-white">{t('account.sign-ins.heading', 'Sign-in providers')}</h2>
  <p class="mb-4 text-sm text-zinc-500 dark:text-zinc-400">{t('account.sign-ins.help', 'The accounts you can sign in with.')}</p>
  <DataTable
    {table}
    listKey="account-sign-in-providers"
    searchPlaceholder={t('account.sign-ins.search', 'Search providers…')}
    searchAriaLabel={t('account.sign-ins.search', 'Search providers…')}
    labelledBy="sign-in-providers-title"
    showSearch={false}
    showFooter={false}
    contentHeight
    bind:globalFilter
  >
    {#snippet cell(cell, row)}
      {#if cell.column.id === 'provider'}
        <span class="font-medium text-zinc-900 dark:text-white">{providerLabel(row.provider)}</span>
      {:else if cell.column.id === 'status'}
        {#if row.connected}
          <span class="text-zinc-900 dark:text-white">{t('account.sign-ins.connected', 'Connected')}</span>
          <span class="block text-xs text-zinc-500 dark:text-zinc-400">{addedText(row.addedAt)}</span>
        {:else}
          <span class="text-zinc-600 dark:text-zinc-400">{t('account.sign-ins.not-connected', 'Not connected')}</span>
        {/if}
      {:else if row.connected && !row.canDisconnect}
        <!-- Disabled for the server's reason, and still reachable by keyboard: aria-disabled keeps it in the tab order and the reason is
             announced with it. Pressing it does nothing. -->
        <button type="button" aria-disabled="true" aria-describedby="why-{row.provider}" class="cursor-not-allowed rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-500 opacity-70 dark:border-zinc-700 dark:text-zinc-400">{t('account.sign-ins.disconnect', 'Disconnect')}</button>
        {#if row.blockedReason}<span id="why-{row.provider}" class="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">{row.blockedReason}</span>{:else}<span id="why-{row.provider}" class="sr-only">{t('account.sign-ins.blocked', 'It cannot be disconnected now.')}</span>{/if}
      {:else if !row.connected && !row.canConnect}
        <span class="text-sm text-zinc-500 dark:text-zinc-400">{t('account.sign-ins.not-available', 'Not available yet')}</span>
      {/if}
    {/snippet}
  </DataTable>
</section>
