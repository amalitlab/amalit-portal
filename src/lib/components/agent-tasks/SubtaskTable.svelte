<!--
  portal#3826 — a task's direct sub tasks as a table: handle (a link), title, status, assignee and idle time, one server
  page at a time with the page size and the real total shown, and a search the server runs over the whole set (not the
  loaded page). Rows are the children `amalit team task list --parent <handle>` prints.

  The first page comes from the page's own load; search and Previous/Next read ./children. Every read is fenced by
  generation, so a slow answer for an older search or another task never lands over a newer one, and a failed read says so
  instead of showing an empty list.
-->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import PartyLabel from './PartyLabel.svelte';
  import TaskHandle from './TaskHandle.svelte';
  import TaskStateChips from './TaskStateChips.svelte';
  import { taskHref } from '$lib/agent-tasks/handle';
  import { SUBTASK_PAGE_SIZE, SUBTASK_SEARCH_MAX } from '$lib/agent-tasks/paging';
  import { relativeTime } from '$lib/tickers/format';
  import { fmtRunTime } from '$lib/flow/runs';
  import { t } from '$lib/i18n/t';
  import type { AgentTaskRow, TaskRead } from '$lib/agent-tasks/types';

  type Page = { items: AgentTaskRow[]; total: number; hasMore: boolean; offset: number; pageSize: number; text: string };
  type PageRead = TaskRead<Page> | { kind: 'invalid-search' };

  let { initial, appId, taskId, basePath }: { initial: PageRead; appId: string; taskId: string; basePath: string } = $props();

  let view = $state<PageRead>(untrack(() => initial));
  let typed = $state('');
  let pending = $state(false);
  let failed = $state(false);
  let generation = 0;
  let scope = untrack(() => `${appId}:${taskId}`);
  let lastInitial = untrack(() => initial);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Idle time is read against one clock per render of the rows, not re-derived on every tick.
  let now = $state(Date.now());

  // SvelteKit reuses this component across task navigations: a new task is re-seeded, never shown the old rows.
  $effect(() => {
    const source = initial;
    const next = `${appId}:${taskId}`;
    untrack(() => {
      generation++;
      clearTimeout(timer);
      const sameTask = next === scope;
      // A fresh read for the SAME task (a reload of the page data) must not throw away a search the reader is in the middle of.
      const keepSearch = sameTask && source !== lastInitial && view.kind === 'ok' && view.value.text !== '';
      if (!keepSearch) {
        view = next !== scope && source === lastInitial ? { kind: 'failed' } : source;
        typed = '';
      }
      scope = next;
      lastInitial = source;
      pending = false;
      failed = false;
      now = Date.now();
    });
  });
  onDestroy(() => { generation++; clearTimeout(timer); });

  const page = $derived(view.kind === 'ok' ? view.value : null);
  const items = $derived(page?.items ?? []);
  const total = $derived(page?.total ?? 0);
  const offset = $derived(page?.offset ?? 0);
  const searching = $derived((page?.text ?? '') !== '');
  const first = $derived(items.length === 0 ? 0 : offset + 1);
  const last = $derived(offset + items.length);

  async function read(text: string, at: number) {
    const current = ++generation;
    pending = true;
    failed = false;
    try {
      const response = await fetch(`/app/apps/${encodeURIComponent(appId)}/tasks/${encodeURIComponent(taskId)}/children?offset=${at}&q=${encodeURIComponent(text)}`);
      if (!response.ok) throw new Error('unavailable');
      const result: PageRead = await response.json();
      if (current !== generation) return;
      // The endpoint answers a timeout or a refused read as HTTP 200 with a non-ok kind: that is a failed read, and the
      // rows and the search box stay (a read that did not happen is not a page that is empty).
      if (result.kind !== 'ok') throw new Error('unavailable');
      {
        const p = result.value;
        if (!Array.isArray(p.items) || typeof p.total !== 'number' || p.total < 0 || p.items.length > SUBTASK_PAGE_SIZE) throw new Error('unavailable');
        // A page past the end (rows left since it was read): go back to the first page of the same search.
        if (p.items.length === 0 && p.total > 0 && at > 0) { void read(text, 0); return; }
      }
      view = result;
      now = Date.now();
    } catch {
      if (current === generation) failed = true;
    } finally {
      if (current === generation) pending = false;
    }
  }

  function onInput() {
    clearTimeout(timer);
    // Each keystroke supersedes the last read; the new one starts after a short pause.
    timer = setTimeout(() => { void read(typed.trim(), 0); }, 300);
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    clearTimeout(timer);
    void read(typed.trim(), 0);
  }

  const columns: PortalColumnDef<AgentTaskRow>[] = [
    { id: 'handle', accessorFn: (r) => r.handle ?? '', header: t('app.tasks.col.handle', 'Handle'), enableSorting: false, size: 100 },
    { id: 'title', accessorFn: (r) => r.title, header: t('app.tasks.col.task', 'Task'), enableSorting: false, size: 200 },
    { id: 'status', accessorFn: (r) => r.status, header: t('app.tasks.col.status', 'Status'), enableSorting: false, size: 170 },
    { id: 'assignee', accessorFn: (r) => r.assignee?.name ?? '', header: t('app.tasks.col.assignee', 'Assignee'), enableSorting: false, size: 240 },
    { id: 'idle', accessorFn: (r) => r.updatedAt ?? r.createdAt ?? '', header: t('app.tasks.col.idle', 'Idle'), enableSorting: false, size: 120 },
  ];
  const table = createSvelteTable<AgentTaskRow>({
    get data() { return items; },
    columns,
    // The server filters and pages; the grid shows exactly the rows it was given.
    manualFiltering: true,
    manualPagination: true,
    enableGlobalFilter: false,
    autoResetPageIndex: false,
    initialState: { pagination: { pageIndex: 0, pageSize: SUBTASK_PAGE_SIZE } },
  });
</script>

{#if view.kind === 'failed' || view.kind === 'not-participant' || view.kind === 'invalid-search'}
  <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
    {t('app.tasks.subtasks.failed', 'Couldn’t load the sub tasks. Reload the page to try again.')}
  </div>
{:else if total === 0 && !searching && !pending}
  <p class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="no-subtasks">{t('app.tasks.subtasks.none', 'No sub tasks')}</p>
{:else}
  <form role="search" onsubmit={submit} class="mb-3">
    <input
      type="search"
      bind:value={typed}
      oninput={onInput}
      maxlength={SUBTASK_SEARCH_MAX}
      aria-label={t('app.tasks.subtasks.search', 'Search sub tasks')}
      placeholder={t('app.tasks.subtasks.search', 'Search sub tasks')}
      class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none sm:max-w-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-400"
    />
  </form>
  <div class="min-w-0" aria-busy={pending} data-testid="subtasks-table">
    {#if items.length === 0}
      <p class="text-sm text-zinc-500 dark:text-zinc-400" data-testid="no-subtask-matches">{t('app.tasks.subtasks.no-match', 'No sub task matches “{text}”.', { text: page?.text ?? '' })}</p>
    {:else}
      <DataTable
        {table}
        listKey="task-subtasks"
        searchPlaceholder={t('app.tasks.subtasks.search', 'Search sub tasks')}
        searchAriaLabel={t('app.tasks.subtasks.search', 'Search sub tasks')}
        showSearch={false}
        showFooter={false}
        contentHeight
        phoneHiddenColumns={['handle', 'status', 'assignee', 'idle']}
        fitOnPhone
      >
        {#snippet cell(cell, row)}
          {#if cell.column.id === 'handle'}
            <a href={taskHref(basePath, row)} class="text-indigo-700 underline dark:text-indigo-300"><TaskHandle handle={row.handle} /></a>
          {:else if cell.column.id === 'title'}
            <!-- Phone: the Handle column is hidden too, so the handle leads the one remaining cell. -->
            <span class="mb-1 block sm:hidden"><a href={taskHref(basePath, row)} class="text-indigo-700 underline dark:text-indigo-300"><TaskHandle handle={row.handle} /></a></span>
            <a href={taskHref(basePath, row)} class="text-indigo-700 underline [overflow-wrap:anywhere] dark:text-indigo-300">{row.title}</a>
            <!-- On a phone the Status, Assignee and Idle columns are hidden (phoneHiddenColumns), so their facts ride under the title. -->
            <span class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 sm:hidden dark:text-zinc-400" data-testid="subtask-phone-facts">
              <TaskStateChips task={row} />
              {#if row.assignee}<PartyLabel party={row.assignee} showUrn={false} />{/if}
              <time datetime={row.updatedAt ?? row.createdAt ?? undefined}>{relativeTime(row.updatedAt ?? row.createdAt, now)}</time>
            </span>
          {:else if cell.column.id === 'status'}
            <TaskStateChips task={row} />
          {:else if cell.column.id === 'assignee'}
            <PartyLabel party={row.assignee} emptyTitle={t('app.tasks.subtasks.no-assignee', 'Nobody is assigned')} />
          {:else if cell.column.id === 'idle'}
            <time datetime={row.updatedAt ?? row.createdAt ?? undefined} title={fmtRunTime(row.updatedAt ?? row.createdAt)}>{relativeTime(row.updatedAt ?? row.createdAt, now)}</time>
          {/if}
        {/snippet}
      </DataTable>
    {/if}
  </div>
  <div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
    <LiveRegion data-testid="subtasks-count"><span>
      {total === 0
        ? t('app.tasks.subtasks.count-none', '0 of {total}', { total })
        : t('app.tasks.subtasks.count', '{first}–{last} of {total}, {size} per page', { first, last, total, size: SUBTASK_PAGE_SIZE })}
    </span></LiveRegion>
    <span class="flex gap-2">
      <button
        type="button"
        disabled={pending || offset === 0}
        onclick={() => read(page?.text ?? '', Math.max(0, offset - SUBTASK_PAGE_SIZE))}
        class="rounded border border-zinc-300 px-3 py-1 text-sm text-zinc-800 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200"
      >{t('app.tasks.subtasks.previous', 'Previous')}</button>
      <button
        type="button"
        disabled={pending || !page?.hasMore}
        onclick={() => read(page?.text ?? '', offset + SUBTASK_PAGE_SIZE)}
        class="rounded border border-zinc-300 px-3 py-1 text-sm text-zinc-800 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200"
      >{t('app.tasks.subtasks.next', 'Next')}</button>
    </span>
  </div>
  {#if failed}
    <p role="alert" class="mt-2 text-sm text-red-700 dark:text-red-300">{t('app.tasks.subtasks.load-failed', 'Couldn’t load the sub tasks. Try again.')}</p>
  {/if}
{/if}
