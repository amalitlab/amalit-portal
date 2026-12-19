<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import LiveOutcome from '$lib/components/LiveOutcome.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { cellText } from '$lib/empty-cell';
  import { formatPortalDate } from '$lib/format-portal-date';
  import { failedSubmission, submittedForm } from '$lib/forms/submitted-form';
  import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import { t } from '$lib/i18n/t';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { type ColumnFormatters, makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { AppAttachmentsResult } from './app-attachments';
  import AppAttachmentDetachDialog from './AppAttachmentDetachDialog.svelte';
  import { detachAppAttachmentSchema } from './schema';

  // portal#3420: the Apps this memory is attached to, one row per attachment (hrn:node:hadronmemory.com:specs:cor:dmo:060:22).
  // The user wants to see where the memory is attached and detach it from an App. The server decides who gets the list:
  // a withheld list leaves this section out, because "no attachments" would be a claim about the memory, not about the viewer.
  type Fields = Infer<typeof detachAppAttachmentSchema, 'zod4'>;
  let { attachments, detachForm, result = null }: {
    attachments: AppAttachmentsResult;
    detachForm: SuperValidated<Fields, App.Superforms.Message>;
    result?: unknown;
  } = $props();

  type Row = {
    linkHandle: string;
    /** What the App cell shows, and what the search matches: the name, or the fixed unnamed text. */
    app: string;
    appUrn: string | null;
    by: string | null;
    attached: number;
    attachedText: string;
    active: boolean;
  };
  const inactiveText = t('memory-info.apps.inactive', 'Inactive');
  const unnamed = t('memory-info.apps.unnamed', 'an App in another organization');
  const toMillis = (v: string) => {
    const ms = Number(v);
    return new Date(Number.isFinite(ms) && v !== '' ? ms : v).getTime();
  };
  // The attacher is shown only on a row that names its App: a withheld App's attacher is never shown, even if sent.
  const rows = $derived<Row[]>(
    attachments.state !== 'ok' ? [] : attachments.rows.map((l) => ({
      linkHandle: l.linkHandle,
      app: l.app?.name ?? unnamed,
      appUrn: l.app?.urn ?? null,
      by: l.app ? l.attachedByHandle : null,
      attached: toMillis(l.createdAt),
      attachedText: Number.isNaN(toMillis(l.createdAt)) ? '' : formatPortalDate(new Date(toMillis(l.createdAt)).toISOString()),
      active: l.active,
    })),
  );
  const total = $derived(attachments.state === 'ok' ? attachments.total : 0);

  let search = $state('');
  const columns: PortalColumnDef<Row>[] = [
    { accessorKey: 'app', id: 'app', header: t('memory-info.apps.col.app', 'App'), enableHiding: false, size: 240 },
    // Sized so all four columns fit at 640px (the first desktop width): 240 + 130 + 110 + 100.
    { accessorKey: 'by', id: 'by', header: t('memory-info.apps.col.by', 'Attached by'), size: 130 },
    { accessorFn: (r: Row) => r.attached, id: 'attached', header: t('memory-info.apps.col.attached', 'Attached'), size: 110 },
    { id: 'actions', header: t('memory-info.apps.col.actions', 'Actions'), enableSorting: false, enableHiding: false, size: 100 },
  ];
  const fmt: ColumnFormatters = { attached: (v) => (Number.isNaN(Number(v)) ? '' : formatPortalDate(new Date(Number(v)).toISOString())) };
  const table = createSvelteTable<Row>({
    get data() { return rows; }, columns,
    // Everything the App cell renders is searchable: the name, the URN and the Inactive badge.
    globalFilterFn: makeGlobalFilterFn<Row>(fmt, { app: (row) => `${row.appUrn ?? ''} ${row.active ? '' : inactiveText}` }),
    enableColumnResizing: true, columnResizeMode: 'onChange',
    state: { get globalFilter() { return search; } },
    onGlobalFilterChange: (u) => { search = typeof u === 'function' ? u(search) : u; },
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });

  const { form: values, message, enhance, submit, submitting } = superForm(untrack(() => {
    // Only THIS memory's submission seeds the form: a result that outlived a navigation carries another memory's form id.
    const mine = submittedForm<Fields>(result as never, 'detachAppAttachment');
    const submitted = mine && mine.id === detachForm.id ? mine : null;
    return (failedSubmission<Fields>(result as never, 'detachAppAttachment', detachForm.id) as SuperValidated<Fields, App.Superforms.Message> | null) ?? { ...detachForm, message: submitted?.message };
  }), {
    validators: zod4Client(detachAppAttachmentSchema), invalidateAll: 'force', resetForm: true,
    // portal#2751: the default onError rethrows a POST that never got an answer; say the outcome is unknown instead.
    onError: postFailureOnError((): MessageSink => message, postFailureText({ kind: 'change', what: t('memory-info.apps.detach-unconfirmed', 'the memory was detached') })),
  });

  let pending = $state<Row | null>(null);
  async function detach() {
    // Close first, synchronously: a second press on Confirm finds nothing pending, so the handle posts once.
    const row = pending;
    if (!row || $submitting) return;
    pending = null;
    $values.linkHandle = row.linkHandle;
    await tick();
    submit();
  }
</script>

{#if attachments.state !== 'withheld'}
  <section>
    <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">{t('memory-info.apps', 'App attachments')}</h2>
    {#if attachments.state === 'signed-out'}
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('memory-info.apps.signed-out', 'Sign in again to see this memory’s App attachments.')}</p>
    {:else if attachments.state === 'failed'}
      <p class="text-sm text-red-600 dark:text-red-400">{t('memory-info.apps.failed', 'We couldn’t load this memory’s App attachments. Reload the page to try again.')}</p>
    {:else if rows.length === 0}
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('memory-info.apps.none', 'Not attached to any App.')}</p>
    {:else}
      <DataTable {table} listKey="memory:app-attachments"
        searchPlaceholder={t('memory-info.apps.search', 'Search Apps…')} searchAriaLabel={t('memory-info.apps.search', 'Search Apps…')} bind:globalFilter={search}
        fitOnPhone phoneHiddenColumns={['by', 'attached', 'actions']}>
        {#snippet cell(cell, row)}
          {#if cell.column.id === 'app'}
            {#if row.appUrn}
              <span class="font-medium text-zinc-900 dark:text-white">{row.app}</span>
            {:else}
              <span class="text-zinc-600 dark:text-zinc-300">{row.app}</span>
            {/if}
            {#if !row.active}
              <span data-testid="app-attachment-inactive" class="ml-2 rounded border border-amber-500 px-1.5 py-0.5 text-xs text-amber-800 dark:border-amber-400 dark:text-amber-200">{inactiveText}</span>
            {/if}
            {#if row.appUrn}<div class="mt-1"><Urn value={row.appUrn} type="app" size={10} /></div>{/if}
            <!-- Below `sm` the Attached by, Attached and Actions columns are hidden, so this cell carries what they hold. -->
            <div class="sm:hidden">
              {#if row.by || row.attachedText}
                <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{[row.by ? t('memory-info.apps.by', 'Attached by {name}', { name: row.by }) : '', row.attachedText].filter(Boolean).join(' · ')}</p>
              {/if}
              <button type="button" data-testid="app-attachment-detach-phone" aria-label={t('memory-info.apps.detach-aria', 'Detach {name}', { name: row.app })} disabled={$submitting} onclick={() => { pending = row; }}
                class="mt-2 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('memory-info.apps.detach-button', 'Detach')}</button>
            </div>
          {:else if cell.column.id === 'attached'}
            <div class="truncate">{cellText(row.attachedText)}</div>
          {:else if cell.column.id === 'actions'}
            <button type="button" data-testid="app-attachment-detach" aria-label={t('memory-info.apps.detach-aria', 'Detach {name}', { name: row.app })} disabled={$submitting} onclick={() => { pending = row; }}
              class="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('memory-info.apps.detach-button', 'Detach')}</button>
          {:else}
            <div class="truncate">{cellText(cell.getValue() as string | null)}</div>
          {/if}
        {/snippet}
      </DataTable>
      {#if rows.length < total}
        <p class="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t('memory-info.apps.partial', 'Showing {shown} of {total}', { shown: rows.length, total })}</p>
      {/if}
    {/if}
    <LiveOutcome failed={$message?.type === 'error'}>
      {#if $message}
        <p class="mt-3 text-sm {$message.type === 'error' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300'}">{$message.text}</p>
      {/if}
    </LiveOutcome>
  </section>
  <form method="POST" action="?/detachApp" use:enhance novalidate class="hidden">
    <input type="hidden" name="_kind" value="detachAppAttachment" />
    <input type="hidden" name="linkHandle" value={$values.linkHandle} />
  </form>
  {#if pending}
    <AppAttachmentDetachDialog app={pending.appUrn ? { name: pending.app, urn: pending.appUrn } : null} attachedText={pending.attachedText} busy={$submitting} onconfirm={detach} oncancel={() => { pending = null; }} />
  {/if}
{/if}
