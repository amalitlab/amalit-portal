<!--
  portal#3594 (amalit-server#7905) — the People section of the team report: per person, their open
  tasks with the age of each, oldest first, as the server ordered them. One DataTable, like the worker
  grid above it. A former member is marked; a person shows once, name then URN; every cut (people, or
  one person's tasks) is said in words, never silent. An absent field, and a reader who may not read the
  App's tasks, render nothing at all (see rosterPeopleView).
-->
<script lang="ts">
  import DataTable from '$lib/components/table/DataTable.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import TaskHandle from './TaskHandle.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { t } from '$lib/i18n/t';
  import { taskHref } from '$lib/agent-tasks/handle';
  import { taskDisplayState, taskStateLabel } from '$lib/agent-tasks/status';
  import {
    ageLabel,
    oldestAgeSeconds,
    peopleNote,
    personName,
    personTasksNote,
    personUrn,
    rosterPeopleView,
  } from '$lib/agent-tasks/roster-people';
  import type { AgentTaskRow, TeamRoster, TeamRosterPerson } from '$lib/agent-tasks/types';

  let { roster, basePath }: { roster: Pick<TeamRoster, 'people' | 'peopleTotal' | 'peopleTruncated'>; basePath: string } = $props();

  const view = $derived(rosterPeopleView(roster));
  const note = $derived(peopleNote(view));

  interface PersonRow {
    person: TeamRosterPerson;
    name: string;
    openTasks: number;
    oldest: number;
    tasks: string;
  }

  const rows = $derived<PersonRow[]>(
    view.kind === 'list'
      ? view.people.map((person) => ({
          person,
          name: [personName(person), person.handle ?? ''].join(' ').trim(),
          openTasks: person.openTaskCount,
          oldest: oldestAgeSeconds(person) ?? 0,
          tasks: person.tasks.map((x) => `${x.title} ${x.handle ?? ''}`).join(' '),
        }))
      : [],
  );

  let globalFilter = $state('');
  const columns: PortalColumnDef<PersonRow>[] = [
    { id: 'name', accessorFn: (r) => r.name, header: t('app.tasks.roster.people.col.person', 'Person'), enableHiding: false, size: 260 },
    { id: 'openTasks', accessorFn: (r) => r.openTasks, header: t('app.tasks.roster.people.col.open', 'Open tasks'), size: 110 },
    { id: 'oldest', accessorFn: (r) => r.oldest, header: t('app.tasks.roster.people.col.oldest', 'Oldest'), size: 110 },
    { id: 'tasks', accessorFn: (r) => r.tasks, header: t('app.tasks.roster.people.col.tasks', 'Tasks'), enableSorting: false, size: 520 },
  ];
  const table = createSvelteTable<PersonRow>({
    get data() { return rows; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    globalFilterFn: makeGlobalFilterFn<PersonRow>({}),
    // The server's order is oldest open task first; the Oldest column, descending, is that order.
    initialState: { pagination: { pageIndex: 0, pageSize: 20 }, sorting: [{ id: 'oldest', desc: true }] },
  });
</script>

  {#snippet taskList(p: TeamRosterPerson)}
    <div class="flex min-w-0 flex-col gap-1 text-sm">
      <ul class="flex min-w-0 flex-col gap-1">
        {#each p.tasks as x (x.id)}
          <li class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <a href={taskHref(basePath, x)} class="min-w-0 [overflow-wrap:anywhere] text-indigo-600 hover:underline dark:text-indigo-300">{x.title}</a>
            <TaskHandle handle={x.handle} />
            <span class="text-xs text-zinc-600 dark:text-zinc-400">{taskStateLabel(taskDisplayState({ status: x.status as AgentTaskRow['status'], queued: false }), x.status)}</span>
            {#if x.blocked}
              <span class="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t('app.tasks.roster.people.blocked', 'Blocked')}</span>
            {/if}
            <span class="text-xs text-zinc-600 dark:text-zinc-400" title={x.since}>{t('app.tasks.roster.people.age', 'assigned {age} ago', { age: ageLabel(x.ageSeconds) })}</span>
          </li>
        {/each}
      </ul>
      {#if personTasksNote(p)}
        <p class="text-xs text-zinc-600 dark:text-zinc-400">{personTasksNote(p)}</p>
      {/if}
    </div>
  {/snippet}

{#if view.kind !== 'hidden'}
  <section class="mt-6 space-y-2" aria-labelledby="roster-people-title">
    <h2 id="roster-people-title" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t('app.tasks.roster.people.title', 'People')}</h2>
    {#if view.kind === 'empty'}
      <div class="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300">
        {t('app.tasks.roster.people.empty', 'No one holds an open task.')}
      </div>
    {:else}
      {#if note}
        <p class="text-xs text-zinc-600 dark:text-zinc-400">{note}</p>
      {/if}
      <DataTable
        {table}
        fitOnPhone
        phoneHiddenColumns={['openTasks', 'oldest', 'tasks']}
        listKey="app-tasks:roster-people"
        searchPlaceholder={t('app.tasks.roster.people.search', 'Search people and their tasks…')}
        searchAriaLabel={t('app.tasks.roster.people.search', 'Search people and their tasks…')}
        bind:globalFilter
      >
        {#snippet cell(cell, row)}
          {@const p = row.person}
          {#if cell.column.id === 'name'}
            <div class="flex min-w-0 flex-col gap-0.5">
              <span class="inline-flex min-w-0 flex-wrap items-center gap-1.5">
                <span class="font-medium text-zinc-900 [overflow-wrap:anywhere] dark:text-zinc-100">{personName(p)}</span>
                {#if p.formerMember}
                  <span class="inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">{t('app.tasks.roster.people.former', 'Former member')}</span>
                {/if}
              </span>
              {#if personUrn(p)}
                <span class="block max-w-full min-w-0"><Urn value={personUrn(p) as string} type="user" size={10} compact /></span>
              {/if}
              <!-- Phone: the count, the oldest age and the tasks fold in here; their columns are hidden below sm (portal#3594, UX). -->
              <div class="mt-1 flex min-w-0 flex-col gap-1.5 sm:hidden" data-people-phone-summary>
                <span class="text-xs text-zinc-700 dark:text-zinc-300">{t('app.tasks.roster.people.summary', '{n} open · oldest {age}', { n: p.openTaskCount, age: p.tasks.length ? ageLabel(row.oldest) : '—' })}</span>
                {@render taskList(p)}
              </div>
            </div>
          {:else if cell.column.id === 'openTasks'}
            <span>{p.openTaskCount}</span>
          {:else if cell.column.id === 'oldest'}
            <span>{p.tasks.length ? ageLabel(row.oldest) : '—'}</span>
          {:else if cell.column.id === 'tasks'}
            {@render taskList(p)}
          {/if}
        {/snippet}
      </DataTable>
    {/if}
  </section>
{/if}
