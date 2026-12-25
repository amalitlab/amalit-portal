<script lang="ts">
  import DataTable from "$lib/components/table/DataTable.svelte";
  import Urn from "$lib/components/Urn.svelte";
  import LiveRegion from "$lib/components/LiveRegion.svelte";
  import { createSvelteTable } from "$lib/table/createSvelteTable.svelte";
  import type { PortalColumnDef } from "$lib/table/features";
  import { t } from "$lib/i18n/t";
  import { formatPortalDateTime } from "$lib/format-portal-date";
  import {
    EARLIER_GRANT_LABEL,
    earlierGrantsByAgent,
    type EarlierGrant,
    type EarlierGrantPage,
  } from "$lib/grants/earlier";
  import RevokeEarlier from "./RevokeEarlier.svelte";

  // hadron-portal#3031 acceptance 3. A null `earlier` is a read that did not answer, which is not "none".
  let { earlier, appId, revokeAction }: { earlier: EarlierGrantPage | null; appId: string; revokeAction?: string } = $props();
  // A reload that fails (after a revoke, say) must not take the table, and the answer beside the row, away: the last
  // page that did answer stays, with a note that it may be out of date.
  // The kept page is tied to the App it answered for: another App's rows are never shown in its place.
  let kept = $state<{ appId: string; page: EarlierGrantPage } | null>(null);
  $effect(() => {
    if (earlier) kept = { appId, page: earlier };
  });
  const shown = $derived(earlier ?? (kept && kept.appId === appId ? kept.page : null));
  const rows = $derived(shown ? earlierGrantsByAgent(shown.items) : []);
  let globalFilter = $state("");
  const columns: PortalColumnDef<EarlierGrant>[] = [
    { id: "agent", header: t("grants.earlier.agent", "Agent"), accessorFn: (g) => `${g.worker.agent?.name ?? ""} ${g.worker.agent?.urn ?? ""}`, enableHiding: false, size: 200 },
    { id: "worker", header: t("grants.earlier.worker", "Worker"), accessorFn: (g) => `${g.worker.name} ${g.worker.urn ?? ""}`, size: 200 },
    { id: "name", header: t("grants.earlier.name", "Grant"), accessorFn: (g) => EARLIER_GRANT_LABEL[g.name], size: 170 },
    { id: "grantedAt", header: t("grants.earlier.granted", "Given"), accessorFn: (g) => g.grantedAt, size: 150 },
    { id: "state", header: t("grants.earlier.state", "State"), accessorFn: (g) => (g.revokedAt ? t("grants.earlier.revoked", "Revoked") : t("grants.earlier.not-revoked", "Not revoked")), size: 120 },
    { id: "revoke", header: "", accessorFn: () => "", enableHiding: false, enableSorting: false, size: 150 },
  ];
  const table = createSvelteTable<EarlierGrant>({
    get data() {
      return rows;
    },
    columns,
    // The row id is the grant's id: DataTable keys each row, and so its cells (and each Revoke's own state), by it. A
    // row prepended by a reload keeps its neighbours' state (earlier-grants-3031.client.test.ts).
    getRowId: (g) => g.id,
    manualPagination: true,
    state: {
      get globalFilter() {
        return globalFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      globalFilter = typeof u === "function" ? u(globalFilter) : u;
    },
    globalFilterFn: "includesString",
    initialState: { pagination: { pageIndex: 0, pageSize: 200 } },
  });
</script>

<section aria-labelledby="earlier-grants-title" class="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
  <h2 id="earlier-grants-title" class="text-xl font-semibold">{t("grants.earlier.title", "Given before signed grants")}</h2>
  <p class="text-sm text-zinc-600 dark:text-zinc-400">
    {t("grants.earlier.intro", "Worker grants given before workers.staff and app.members became signed grants. They stay listed under the Agent and can be revoked. A workers.staff or app.members row allows nothing, live or revoked.")}
  </p>
  {#if shown === null}
    <p role="alert" class="text-sm">{t("grants.earlier.unavailable", "These could not be loaded just now. This is not an empty list. Refresh to try again.")}</p>
  {:else if rows.length === 0}
    <p class="text-sm">{t("grants.earlier.empty", "No grants were given this way.")}</p>
  {:else}
    <DataTable
      {table}
      bind:globalFilter
      listKey="app-grants-earlier"
      searchPlaceholder={t("grants.earlier.search", "Search these grants…")}
      searchAriaLabel={t("grants.earlier.search-label", "Search grants given before signed grants")}
      showFooter={false}
      stickyEndColumn="revoke"
    >
      {#snippet cell(c, g)}
        {#if c.column.id === "agent"}
          {#if g.worker.agent}
            <div class="font-medium">{g.worker.agent.name}</div>
            {#if g.worker.agent.urn}<Urn value={g.worker.agent.urn} type="agent" size={8} />{/if}
          {:else}
            <span class="text-zinc-500">{t("grants.earlier.no-agent", "No Agent")}</span>
          {/if}
        {:else if c.column.id === "worker"}
          <div>{g.worker.name}</div>
          {#if g.worker.urn}<Urn value={g.worker.urn} type="worker" size={8} />{/if}
        {:else if c.column.id === "name"}
          <code>{EARLIER_GRANT_LABEL[g.name]}</code>
        {:else if c.column.id === "grantedAt"}
          <time datetime={g.grantedAt}>{formatPortalDateTime(g.grantedAt)}</time>
        {:else if c.column.id === "state"}
          {#if g.revokedAt}
            <span>{t("grants.earlier.revoked", "Revoked")}</span>
            <time class="block text-xs text-zinc-500" datetime={g.revokedAt}>{formatPortalDateTime(g.revokedAt)}</time>
          {:else}<span>{t("grants.earlier.not-revoked", "Not revoked")}</span>{/if}
        {:else if c.column.id === "revoke"}
          {#if revokeAction}<RevokeEarlier grant={g} action={revokeAction} />{/if}
        {/if}
      {/snippet}
    </DataTable>
    <!-- portal#3657: a reload that fails after a revoke is announced from a region mounted with the table. -->
    <LiveRegion data-testid="earlier-stale-region">
      {#if earlier === null}<p class="text-sm">{t("grants.earlier.stale", "These could not be refreshed and may be out of date.")}</p>{/if}
    </LiveRegion>
    {#if shown.total > shown.items.length}<p class="text-sm">{t("grants.earlier.partial", "Showing the newest {shown} of {total}. The older ones are not listed here.", { shown: shown.items.length, total: shown.total })}</p>{/if}
  {/if}
</section>
