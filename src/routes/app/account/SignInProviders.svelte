<script lang="ts">
  // amalit-portal#3700 (ruling A, amalit-server#9061 item 1a): the sign-in providers a person can use, and which are connected.
  // Everything shown is the server's answer (`mySignIns` and the page addresses in `serverInfo`): the portal counts nothing and
  // calls nothing. Connect and Disconnect are links to server-hosted pages, which run the fresh sign-in on the server origin and
  // do the act themselves, with their own confirm and last-way refusal.
  import DataTable from '$lib/components/table/DataTable.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { onMount } from 'svelte';
  import { t } from '$lib/i18n/t';
  import SignInRemovalStop from '$lib/components/SignInRemovalStop.svelte';
  import { formatPortalDate } from '$lib/format-portal-date';
  import { signInRemovalStrings } from '$lib/i18n/sign-in-removal-strings';
  import { openRemovalFor, stopOutcomeText, type SignInRemovalsView, type StopOutcome } from '$lib/sign-in-removals/model';
  import { COLUMN_WIDTHS, addedText, providerLabel, resultText, signInRows, isPlainResult, type SignInProvider, type SignInResult, type SignInRow, type SignInsView } from '$lib/sign-ins/providers';

  let { mine, accountId, result = null, resultProvider = null, removals = null }: { mine: SignInsView; accountId: string | null; result?: SignInResult | null; resultProvider?: SignInProvider | null; removals?: SignInRemovalsView | undefined } = $props();
  // portal#3833: a pending removal is listed beside the provider it concerns, with the same stop as the notice. The date is the
  // browser's own zone, taken once the page is live (the server renders another).
  let live = $state(false);
  onMount(() => { live = true; });
  const dateText = (iso: string) => { void live; return formatPortalDate(iso); };
  let stopOutcome = $state<StopOutcome | null>(null);
  const rows = $derived(signInRows(mine, accountId));
  // A provider is connected now: the offered way back to a person whose providers no longer work is support, never an emailed link.
  const anyConnected = $derived(rows.some((r) => r.connected));

  const columns: PortalColumnDef<SignInRow>[] = [
    { id: 'provider', accessorFn: (r) => providerLabel(r.provider), header: t('account.sign-ins.col.provider', 'Provider'), size: COLUMN_WIDTHS.provider },
    { id: 'status', accessorFn: (r) => (r.connected ? t('account.sign-ins.connected', 'Connected') : t('account.sign-ins.not-connected', 'Not connected')), header: t('account.sign-ins.col.status', 'Status'), size: COLUMN_WIDTHS.status },
    { id: 'action', accessorFn: (r) => r.provider, header: t('account.sign-ins.col.action', 'Action'), size: COLUMN_WIDTHS.action, enableSorting: false },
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
  const plain = $derived(result !== null && isPlainResult(result));
  const disabledClass = 'cursor-not-allowed rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-500 opacity-70 dark:border-zinc-700 dark:text-zinc-400';
  const linkClass = 'inline-block rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800';
</script>

<section data-testid="sign-in-providers">
  <h2 id="sign-in-providers-title" class="mb-1 font-semibold text-zinc-900 dark:text-white">{t('account.sign-ins.heading', 'Sign-in providers')}</h2>
  <p class="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
    {t('account.sign-ins.help', 'The accounts you can sign in with.')}
    {#if anyConnected}{t('account.sign-ins.support', 'If none of them works any more, contact support.')}{/if}
  </p>
  <!-- The result a server page sent back, in the words for its code. The list below is what the server read says now, not what the code claims. -->
  {#if removals?.kind === 'failed'}
    <!-- A failed read is said plainly; an empty list would read as "nothing is pending". -->
    <p data-testid="sign-in-removals-load-failed" class="mb-4 text-sm text-zinc-600 dark:text-zinc-400">{signInRemovalStrings.loadFailed()}</p>
  {/if}
  <LiveRegion>
    {#if stopOutcome}
      <p data-testid="sign-in-removal-outcome" class="mb-4 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">{stopOutcomeText(stopOutcome)}</p>
    {/if}
    {#if result}
      <!-- A success or a plain "nothing changed" is spoken by the live region around it; a refusal is an alert of its own. -->
      {#if plain}
        <p data-testid="sign-in-result" class="mb-4 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950/40 dark:text-green-200">{resultText(result, resultProvider)}</p>
      {:else}
        <p role="alert" data-testid="sign-in-result" class="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">{resultText(result, resultProvider)}</p>
      {/if}
    {/if}
  </LiveRegion>
  <DataTable
    {table}
    listKey="account-sign-in-providers"
    searchPlaceholder={t('account.sign-ins.search', 'Search providers…')}
    searchAriaLabel={t('account.sign-ins.search', 'Search providers…')}
    labelledBy="sign-in-providers-title"
    showSearch={false}
    showFooter={false}
    fitOnPhone
    phoneHiddenColumns={['status', 'action']}
    contentHeight
    bind:globalFilter
  >
    {#snippet cell(cell, row)}
      {#if cell.column.id === 'provider'}
        <span class="font-medium text-zinc-900 dark:text-white">{providerLabel(row.provider)}</span>
        <!-- Below `sm` the Status and Action columns are hidden, so this cell carries what they hold. -->
        <div class="sm:hidden">
          {@render statusBlock(row)}
          <div class="mt-2">{@render actionBlock(row, 'p')}</div>
        </div>
      {:else if cell.column.id === 'status'}
        {@render statusBlock(row)}
      {:else}
        {@render actionBlock(row, 'd')}
      {/if}
    {/snippet}
  </DataTable>
</section>

{#snippet statusBlock(row: SignInRow)}
  {#if row.connected}
    <span class="text-zinc-900 dark:text-white">{t('account.sign-ins.connected', 'Connected')}</span>
    <span class="block text-xs text-zinc-500 dark:text-zinc-400">{addedText(row.addedAt)}</span>
    {@const pending = openRemovalFor(removals, row.provider)}
    {#if pending}
      <span data-testid="sign-in-removal-pending" class="mt-1 block text-xs text-indigo-800 dark:text-indigo-200">{signInRemovalStrings.pendingBadge(dateText(pending.effectiveAt))}</span>
      <div class="mt-1"><SignInRemovalStop id={pending.id} provider={pending.provider} onOutcome={(o) => (stopOutcome = o)} /></div>
    {/if}
  {:else}
    <span class="text-zinc-600 dark:text-zinc-400">{t('account.sign-ins.not-connected', 'Not connected')}</span>
  {/if}
{/snippet}

<!-- `where` keeps the reason's id unique: the action is drawn once in its column and once in the phone layout. -->
{#snippet actionBlock(row: SignInRow, where: string)}
  {#if row.connected && !row.canDisconnect}
    <!-- Disabled for the server's reason, and still reachable by keyboard: aria-disabled keeps it in the tab order and the reason is
         announced with it. Pressing it does nothing; the server page would refuse it too. -->
    <button type="button" aria-disabled="true" aria-describedby="why-{where}-{row.provider}" class={disabledClass}>{t('account.sign-ins.disconnect', 'Disconnect')}</button>
    {#if row.blockedReason}<span id="why-{where}-{row.provider}" class="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">{row.blockedReason}</span>{:else}<span id="why-{where}-{row.provider}" class="sr-only">{t('account.sign-ins.blocked', 'It cannot be disconnected now.')}</span>{/if}
  {:else if row.disconnectLink}
    <a href={row.disconnectLink} data-sveltekit-reload class={linkClass}>{t('account.sign-ins.disconnect', 'Disconnect')}</a>
  {:else if row.connectLink}
    <a href={row.connectLink} data-sveltekit-reload class={linkClass}>{t('account.sign-ins.connect', 'Connect')}</a>
  {:else}
    <!-- Nothing the server lets this person do here: the button is there, disabled, and says why. -->
    <button type="button" aria-disabled="true" aria-describedby="why-{where}-{row.provider}" class={disabledClass}>{row.connected ? t('account.sign-ins.disconnect', 'Disconnect') : t('account.sign-ins.connect', 'Connect')}</button>
    <span id="why-{where}-{row.provider}" class="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">{t('account.sign-ins.not-available', 'Not available yet')}</span>
  {/if}
{/snippet}
