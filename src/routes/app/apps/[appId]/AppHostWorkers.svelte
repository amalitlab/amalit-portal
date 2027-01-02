<script lang="ts">
  import Urn from '$lib/components/Urn.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import ListPageNav from '$lib/components/ListPageNav.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import type { ListPageNavigation } from '$lib/list-page';
  import { fmtRunTime } from '$lib/flow/runs';
  import { t } from '$lib/i18n/t';
  import { placedHostState, registeredHostState, type HostState } from '$lib/host-workers/present';
  import type { HostWorkerRow, HostWorkersRead } from '$lib/host-workers/types';

  /**
   * portal#3323 — which hosts each worker is placed on or listed by. The server joins placements and registrations;
   * this shows them. The words are "placed on" and "listed by", never "running": nothing here says a worker has a live
   * session. A host that lists a worker without a placement is normal, so it is not drawn as a fault.
   */
  let { read, nav }: { read: HostWorkersRead; nav: ListPageNavigation | null } = $props();

  const total = $derived(read.kind === 'ok' ? read.page.total : 0);
  const rows = $derived<HostWorkerRow[]>(read.kind === 'ok' ? read.page.items : []);

  const columns: PortalColumnDef<HostWorkerRow>[] = [
    { id: 'worker', accessorFn: (r) => r.workerName, header: t('app.hosts.worker', 'Worker'), size: 220, enableHiding: false, enableSorting: false },
    { id: 'placed', accessorFn: (r) => r.placedHostsTotal, header: t('app.hosts.placed', 'Placed on'), size: 420, enableSorting: false },
    { id: 'listed', accessorFn: (r) => r.registeredOnlyTotal, header: t('app.hosts.listed', 'Listed by'), size: 420, enableSorting: false },
  ];
  const table = createSvelteTable<HostWorkerRow>({
    get data() { return rows; }, columns, getRowId: (r) => r.workerId,
    initialState: { pagination: { pageIndex: 0, pageSize: 200 } },
  });

  function stateText(s: HostState): string {
    switch (s.kind) {
      case 'live': return t('app.hosts.state.live', 'Live');
      case 'not-live': return t('app.hosts.state.not-live', 'Not live, not yet marked lost');
      case 'lost': return t('app.hosts.state.lost', 'Lost {when}', { when: fmtRunTime(s.at) });
      case 'lost-or-removed': return t('app.hosts.state.lost-or-removed', 'Lost or removed {when}', { when: fmtRunTime(s.at) });
      case 'never-registered': return t('app.hosts.state.never-registered', 'Never registered');
    }
  }
  const muted = 'text-sm text-zinc-500 dark:text-zinc-400';
  const failedMessage = t('app.hosts.failed', 'Hosts could not be loaded; try again in a moment.');
  const refusedMessage = t('app.hosts.refused', 'You can’t see the hosts of this App.');
  // The read counts only workers placed on or listed by a host, so the total says that (#3358).
  const pastEndMessage = $derived(total === 1
    ? t('app.hosts.past-end-one', 'No workers on this page. {total} is placed or listed; go back to see it.', { total })
    : t('app.hosts.past-end', 'No workers on this page. {total} are placed or listed; go back to see them.', { total }));
  const emptyMessage = t('app.hosts.empty', 'No worker is placed on a host or listed by one.');
</script>

{#snippet hostLine(label: string, hostId: string, state: HostState, detail: string | null)}
  <li class="min-w-0">
    <span class="font-medium">{label}</span>
    <code class="block break-all text-xs text-zinc-500 dark:text-zinc-400">{hostId}</code>
    {#if state.kind === 'live'}
      <span class="text-xs text-emerald-700 dark:text-emerald-300" data-host-state={state.kind}>{stateText(state)}</span>
    {:else if state.kind === 'lost'}
      <span class="text-xs text-red-700 dark:text-red-300" data-host-state={state.kind}>{stateText(state)}</span>
    {:else}
      <span class="text-xs text-zinc-600 dark:text-zinc-300" data-host-state={state.kind}>{stateText(state)}</span>
    {/if}
    {#if detail}<span class="block text-xs text-zinc-500 dark:text-zinc-400">{detail}</span>{/if}
  </li>
{/snippet}

<div class="space-y-3">
  <LiveRegion>
    {#if read.kind === 'refused'}
      <p class={muted}>{refusedMessage}</p>
    {:else if read.kind === 'failed'}
      <p class={muted}>{failedMessage}</p>
    {:else if rows.length === 0 && total > 0}
      <p class={muted}>{pastEndMessage}</p>
    {:else if rows.length === 0}
      <p class={muted}>{emptyMessage}</p>
    {/if}
  </LiveRegion>
  {#if read.kind === 'ok' && rows.length === 0 && total > 0 && nav}
    <ListPageNav page={nav} label={t('app.hosts.pages', 'Worker pages')} />
  {:else if read.kind === 'ok' && rows.length > 0}
    <p class={muted}>
      {t('app.hosts.intro', 'Where each worker is placed, and which hosts list it. Placed means the platform chose that host for the worker; a host can also list a worker it was not placed for.')}
    </p>
    <DataTable {table} listKey="apps:hosts:workers" stickyStartColumn="worker" showSearch={false} searchPlaceholder="" searchAriaLabel="" showFooter={false}>
      {#snippet cell(cell, r)}
        {#if cell.column.id === 'worker'}
          <a class="font-medium text-indigo-600 underline dark:text-indigo-300" href="/app/workers/{r.workerId}">{r.workerName}</a>
          {#if r.workerUrn}<div class="mt-1"><Urn value={r.workerUrn} type="worker" size={10} linked workerId={r.workerId} /></div>{/if}
        {:else if cell.column.id === 'placed'}
          <div class="whitespace-normal break-words">
            {#if r.placedHosts.length === 0}
              <span class={muted}>{t('app.hosts.none-placed', 'Not placed on any host')}</span>
            {:else}
              <ul class="space-y-2">
                {#each r.placedHosts as h (h.hostId)}
                  {@render hostLine(h.label, h.hostId, placedHostState(h), `${h.family} · ${h.workdir}`)}
                {/each}
              </ul>
              {#if r.placedHostsTruncated}
                <p class="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-200">
                  {t('app.hosts.cut', 'The list is cut: {shown} of {total} hosts shown.', { shown: r.placedHosts.length, total: r.placedHostsTotal })}
                </p>
              {/if}
            {/if}
          </div>
        {:else}
          <div class="whitespace-normal break-words">
            {#if r.registeredOnly.length === 0}
              <span class={muted}>{t('app.hosts.none-listed', 'No other host lists it')}</span>
            {:else}
              <ul class="space-y-2">
                {#each r.registeredOnly as h (h.hostId)}
                  {@render hostLine(h.label, h.hostId, registeredHostState(h), h.family)}
                {/each}
              </ul>
              {#if r.registeredOnlyTruncated}
                <p class="mt-1 text-xs font-medium text-zinc-700 dark:text-zinc-200">
                  {t('app.hosts.cut', 'The list is cut: {shown} of {total} hosts shown.', { shown: r.registeredOnly.length, total: r.registeredOnlyTotal })}
                </p>
              {/if}
            {/if}
          </div>
        {/if}
      {/snippet}
    </DataTable>
    {#if nav}<ListPageNav page={nav} label={t('app.hosts.pages', 'Worker pages')} />{/if}
  {/if}
</div>
