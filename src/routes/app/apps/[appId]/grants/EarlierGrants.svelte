<script lang="ts">
  import DataTable from "$lib/components/table/DataTable.svelte";
  import Urn from "$lib/components/Urn.svelte";
  import { createSvelteTable } from "$lib/table/createSvelteTable.svelte";
  import type { PortalColumnDef } from "$lib/table/features";
  import { t } from "$lib/i18n/t";
  import {
    EARLIER_GRANT_LABEL,
    earlierGrantsByAgent,
    type EarlierGrant,
    type EarlierGrantPage,
  } from "$lib/grants/earlier";
  import RevokeEarlier from "./RevokeEarlier.svelte";

  // hadron-portal#3031 acceptance 3. A null `earlier` is a read that did not answer, which is not "none".
  let { earlier, revokeAction }: { earlier: EarlierGrantPage | null; revokeAction?: string } = $props();
  const rows = $derived(earlier ? earlierGrantsByAgent(earlier.items) : []);
  let globalFilter = $state("");
  const columns: PortalColumnDef<EarlierGrant>[] = [
    { id: "agent", header: t("grants.earlier.agent", "Agent"), accessorFn: (g) => `${g.worker.agent?.name ?? ""} ${g.worker.agent?.urn ?? ""}`, enableHiding: false, size: 240 },
    { id: "worker", header: t("grants.earlier.worker", "Worker"), accessorFn: (g) => `${g.worker.name} ${g.worker.urn ?? ""}`, size: 240 },
    { id: "name", header: t("grants.earlier.name", "Grant"), accessorFn: (g) => EARLIER_GRANT_LABEL[g.name], size: 200 },
    { id: "grantedAt", header: t("grants.earlier.granted", "Given"), accessorFn: (g) => g.grantedAt, size: 180 },
    { id: "state", header: t("grants.earlier.state", "State"), accessorFn: (g) => (g.revokedAt ? "Revoked" : "Live"), size: 110 },
    { id: "revoke", header: "", accessorFn: () => "", enableHiding: false, enableSorting: false, size: 190 },
  ];
  const table = createSvelteTable<EarlierGrant>({
    get data() {
      return rows;
    },
    columns,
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
  {#if earlier === null}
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
      rowClass={(g) => (g.revokedAt ? "opacity-70" : "")}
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
          <time datetime={g.grantedAt}>{g.grantedAt}</time>
        {:else if c.column.id === "state"}
          {#if g.revokedAt}
            <span>{t("grants.earlier.revoked", "Revoked")}</span>
            <time class="block text-xs text-zinc-500" datetime={g.revokedAt}>{g.revokedAt}</time>
          {:else}<span>{t("grants.earlier.live", "Live")}</span>{/if}
        {:else if c.column.id === "revoke"}
          {#if revokeAction && !g.revokedAt}<RevokeEarlier grant={g} action={revokeAction} />{/if}
        {/if}
      {/snippet}
    </DataTable>
    {#if earlier && earlier.total > earlier.items.length}<p class="text-sm">{t("grants.earlier.partial", "Showing {shown} of {total}.", { shown: earlier.items.length, total: earlier.total })}</p>{/if}
  {/if}
</section>
