<script lang="ts">
  import { BRAND } from '$lib/brand';
  import { cellText, cellTitle } from '$lib/empty-cell';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { formatPortalDate } from '$lib/format-portal-date';
  import { browserTimeZone, formatShareEnd, isoToLocalInput, localInputToIso } from '$lib/memory/share-end-time';
  // #668 — the PRINCIPAL side of memory sharing (spec 023 US3). The grantee
  // side already existed: "Memories shared with me" (#778) and self-removal
  // (#649). This is the owner's half — see who has access, grant, change a
  // role, revoke.
  import { onMount, untrack } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import SelectUser from '$lib/components/SelectUser.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import NodeActionsMenu from '$lib/components/NodeActionsMenu.svelte';
  import { URN_CHIP_COLUMN_PX } from '$lib/agent-tasks/status';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { type ColumnFormatters, makeGlobalFilterFn } from '$lib/table/global-filter';
  import { scopedActionError } from '$lib/forms/scoped-message';
  import { submittedForm } from '$lib/forms/submitted-form';
  import { t } from '$lib/i18n/t';
  import { unconfirmedPostText, postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import { canEditShares, canSeeShares as maySeeShares } from '$lib/memory/can-manage-shares';
  import { type SearchUser, searchUsersPage, userLabel } from '$lib/users/search-user';
  import type { PageData, ActionData } from './$types';
  import { createShareSchema, revokeShareSchema, updateShareEndSchema, updateShareRoleSchema } from './schema';

  type CreateShareForm = Infer<typeof createShareSchema, 'zod4'>;
  type UpdateShareRoleForm = Infer<typeof updateShareRoleSchema, 'zod4'>;
  type UpdateShareEndForm = Infer<typeof updateShareEndSchema, 'zod4'>;
  type RevokeShareForm = Infer<typeof revokeShareSchema, 'zod4'>;
  type CreateShareSuperform = SuperValidated<CreateShareForm, App.Superforms.Message, CreateShareForm>;
  type UpdateShareRoleSuperform = SuperValidated<UpdateShareRoleForm, App.Superforms.Message, UpdateShareRoleForm>;
  type UpdateShareEndSuperform = SuperValidated<UpdateShareEndForm, App.Superforms.Message, UpdateShareEndForm>;
  type RevokeShareSuperform = SuperValidated<RevokeShareForm, App.Superforms.Message, RevokeShareForm>;

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const memory = $derived(data.shareMemory);
  const shares = $derived(data.shares);

  // @codex P1 on #839; #2927. `Memory.shares` is NON-NULL and the server returns `[]` on every unauthorized path, so an
  // empty list is not evidence that nobody has access. The list is only read as a fact about the memory when the server's
  // `Memory.canSeeShares` says the caller may see it; the layout's tab reads the same field.
  const canSeeShares = $derived(maySeeShares({ canSeeShares: memory.canSeeShares }));
  // Every share MUTATION goes through `requireMemorySharePrincipal` (`memory.userId === ctx.userId`, no admin bypass), and
  // identity-scoped actions stay closed under impersonation (hrn:node:hadronmemory.com:specs:cor:acl:100:03). So every
  // share-change control follows this, never `canSeeShares`: a read answer is not write access.
  const canChange = $derived(canEditShares(memory, data.user) && data.impersonation == null);

  type ShareRow = {
    granteeId: string;
    granteeRef: string;
    grantee: string;
    granteeUrn: string | null;
    role: string;
    grantedBy: string;
    grantorUrn: string | null;
    granted: string;
    /** Epoch millis — what the column SORTS on. See the column def. */
    grantedAt: number;
    /** #3342: the share's end instant (ISO), or null when it never ends. */
    endsAt: string | null;
    /** Epoch millis of `endsAt`; the Ends column sorts on it. Undefined sorts last. */
    endsAtMs: number | undefined;
    /** #3342: the server's `MemoryShare.ended`; the only thing "Ended" is read from. */
    ended: boolean;
  };

  // The GRANTEE's stable id is what every mutation is keyed on — never the
  // handle or email shown in the cell. A display field that looks like an
  // identifier is not one (hrn:node:hadronmemory.com:hadron-portal:review:name-field-is-not-identity), and a handle can
  // be changed between the render and the click.
  const rows = $derived<ShareRow[]>(
    (shares ?? []).map((s) => ({
      granteeId: s.grantee.id,
      granteeRef: s.grantee.id,
      grantee: s.grantee.name || s.grantee.handle || s.grantee.email || s.grantee.id,
      granteeUrn: s.grantee.urn,
      role: s.role,
      grantedBy: s.grantor.name || s.grantor.handle || s.grantor.id,
      grantorUrn: s.grantor.urn,
      granted: s.createdAt,
      grantedAt: new Date(Number.isFinite(Number(s.createdAt)) && s.createdAt !== ''
        ? Number(s.createdAt)
        : s.createdAt).getTime(),
      endsAt: s.endsAt ?? null,
      endsAtMs: s.endsAt ? new Date(s.endsAt).getTime() : undefined,
      ended: s.ended === true,
    })),
  );

  const roleLabel = (role: string) =>
    role === 'writer'
      ? t('memory-share.role.writer', 'Writer')
      : t('memory-share.role.reader', 'Reader');

  const formatGranted = (value: string | number) => {
    const ms = Number(value);
    const d = new Date(Number.isFinite(ms) && value !== '' ? ms : value);
    return Number.isNaN(d.getTime()) ? '' : formatPortalDate(d.toISOString());
  };

  let globalFilter = $state('');
  const columns: PortalColumnDef<ShareRow>[] = [
    { accessorKey: 'grantee', header: t('memory-share.col.person', 'Person'), enableHiding: false, size: 200 },
    { accessorKey: 'granteeUrn', id: 'granteeUrn', header: 'URN', size: 260 },
    { accessorKey: 'role', id: 'role', header: t('memory-share.col.role', 'Role'), size: 150 },
    // portal#2509: 200, not 160. On a touch pointer the URN chip's reveal toggle and
    // two copy buttons are 44px targets (140px with gaps); 160 less the cell's 32px
    // padding cannot hold them.
    // portal#2619: 200 still left the value 39px wide at 390 and 140px at 1280, under the 150px chip floor
    // (scripts/test-table-cell-overflow-layout.mjs, CELL_KIND=memory-shares), so it takes the chip column width.
    // #3342: when the share ends, in the viewer's zone with the zone named. "Ended" is text, not colour alone.
    { accessorFn: (r: ShareRow) => r.endsAtMs, id: 'endsAt', header: t('memory-share.col.ends', 'Ends'), size: 200, sortUndefined: 'last' },
    { accessorKey: 'grantedBy', id: 'grantedBy', header: t('memory-share.col.granted-by', 'Shared by'), size: URN_CHIP_COLUMN_PX },
    // @copilot on #839: an `accessorKey` on the raw string sorts by WALL CLOCK
    // and ignores the offset — the `DateTime` scalar only promises a
    // `Date.parse`-able value, so `23:00+02:00` sorts after `22:00Z` while being
    // an hour earlier. `src/lib/table/table-logic.test.ts` pins that exact
    // defect. My previous comment claimed this sorted "by INSTANT" and it did
    // not. An `accessorFn` returning epoch millis does
    // (hrn:node:hadronmemory.com:hadron-portal:review:date-column-sorts-by-instant).
    //
    // The rendered text comes from `fmt` at display time, and the raw wire value
    // is kept as a search extra so a reader can still type what a log line
    // showed them.
    { accessorFn: (r: ShareRow) => r.grantedAt, id: 'granted', header: t('memory-share.col.granted', 'Shared'), size: 120 },
    // @copilot on #839: NOT hideable. The column menu and saved views would
    // otherwise remove the only role and revoke affordances on the page, and a
    // persisted view would keep them gone. Matches `AssetTable`.
    { id: 'actions', header: t('memory-share.col.actions', 'Actions'), size: 220, enableSorting: false, enableHiding: false },
  ];
  // ONE map, read by both the cell and the filter, so the two cannot drift —
  // a `fmt` that disagrees with what is rendered is the same bug one layer down.
  // The BCP 47 tag the tab's copy is written in, so a date follows the text around it, as the copy does when a locale ships (#3459).
  const dateLocale = t('memory-share.end.locale', 'en-US');
  const fmt: ColumnFormatters = {
    granted: (v) => formatGranted(v as string | number),
    endsAt: (v) => (v == null ? t('memory-share.ends.never', 'No end time') : formatShareEnd(new Date(v as number).toISOString(), dateLocale)),
    role: (v) => roleLabel(v as string),
  };

  const table = createSvelteTable<ShareRow>({
    get data() { return rows; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    // The accessor is now epoch millis, so the wire value is carried as a
    // search extra — otherwise a reader who pastes an ISO timestamp matches
    // nothing. Same arrangement as the sessions grid after #820.
    globalFilterFn: makeGlobalFilterFn<ShareRow>(fmt, { granted: (row) => row.granted, endsAt: (row) => (row.ended ? t('memory-share.ended', 'Ended') : '') }),
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });

  // ── Grant ────────────────────────────────────────────────────────────────
  const initialCreateForm = untrack(
    () => (submittedForm<CreateShareForm>(form, 'createShare') as CreateShareSuperform | null) ?? data.createForm,
  );
  const {
    form: createForm,
    errors: createErrors,
    submitting: createSubmitting,
    message: createMessage,
    enhance: createEnhance,
  } = superForm<CreateShareForm, App.Superforms.Message, CreateShareForm>(initialCreateForm, {
    validators: zod4Client(createShareSchema),
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => createMessage, postFailureText({ kind: 'create', what: t('form.share-grant.unconfirmed', 'the grant'), checkIn: t('form.share-grant.unconfirmed.check', 'the people listed on this page') })),
    validationMethod: 'oninput',
    clearOnSubmit: 'none',
    // A browser fires no `input` event while a date-time field is only partly typed, so the live flag can still be false
    // here. The field is read at submit: a half-filled one is never sent as "no end time" (QA, #3446).
    onSubmit: ({ cancel, formElement }) => {
      if (formElement.querySelector<HTMLInputElement>('input[type="datetime-local"]')?.validity.badInput) {
        newEndBad = true;
        cancel();
      }
    },
    onResult: ({ result }) => {
      // Clear the picked grantee only on a SUCCESS, so a refused grant keeps
      // the selection the operator made rather than making them find the
      // person again to read the error.
      if (result.type === 'success') {
        createForm.update((c) => ({ ...c, granteeRef: '', endsAt: undefined }), { taint: false });
        newEndLocal = '';
        newEndBad = false;
        picked = null;
      }
    },
  });
  const createError = $derived(
    scopedActionError<CreateShareForm>(form, 'createShare', $createMessage, $createErrors, ['granteeRef', 'role', 'endsAt', '_kind']) ?? unconfirmedPostText($createMessage),
  );

  // ── End time ─────────────────────────────────────────────────────────────
  // The input is a wall-clock value in the browser's zone; the instant the server stores is written into the hidden
  // `endsAt` as the owner types, with its offset, so the zone is never guessed on the server (#3342).
  let tz = $state('');
  onMount(() => { tz = browserTimeZone(); });
  const tzName = $derived(tz || t('memory-share.end.zone-fallback', 'your browser’s time zone'));

  let newEndLocal = $state('');
  // A half-filled `datetime-local` reads as '' but is not empty (`validity.badInput`): treated as "no end time" it would
  // make a share that never ends, so it is flagged and the form will not submit (LOCAL, #3446).
  let newEndBad = $state(false);
  const badEndText = $derived(t('memory-share.end.incomplete', 'Enter a complete date and time, or empty the field.'));
  function onNewEnd(value: string, badInput = false) {
    newEndLocal = value;
    newEndBad = badInput || (value !== '' && localInputToIso(value) === null);
    const iso = localInputToIso(value);
    createForm.update((c) => ({ ...c, endsAt: iso ?? undefined }), { taint: false });
  }

  const initialEndForm = untrack(
    () => (submittedForm<UpdateShareEndForm>(form, 'updateShareEnd') as UpdateShareEndSuperform | null) ?? data.endForm,
  );
  // No client validator: the Clear button posts `clear=true` with no time, which the schema accepts and a client
  // pass over the store would refuse. The server schema is the authority and refuses an empty change.
  const { submitting: endSubmitting, message: endMessage, errors: endErrors, enhance: endEnhance } = superForm<
    UpdateShareEndForm, App.Superforms.Message, UpdateShareEndForm
  >(initialEndForm, {
    clearOnSubmit: 'none',
    onSubmit: ({ cancel, formElement, submitter }) => {
      // Clear needs no time; Save with a half-filled one is refused, as on the grant form.
      if ((submitter as HTMLButtonElement | null)?.name === 'clear') return;
      if (formElement.querySelector<HTMLInputElement>('input[type="datetime-local"]')?.validity.badInput) {
        editEndBad = true;
        cancel();
      }
    },
    onError: postFailureOnError((): MessageSink => endMessage, postFailureText({ kind: 'change', what: t('form.share-end.unconfirmed', 'the end time was changed') })),
    onResult: ({ result }) => { if (result.type === 'success') editEndFor = null; },
  });
  const endError = $derived(
    scopedActionError<UpdateShareEndForm>(form, 'updateShareEnd', $endMessage, $endErrors, ['endsAt', 'granteeRef', 'clear', '_kind']) ?? unconfirmedPostText($endMessage),
  );
  // One row's end-time form is open at a time, keyed on the grantee like the revoke confirm.
  let editEndFor = $state<string | null>(null);
  let editEndLocal = $state('');
  let editEndIso = $state('');
  // The refusal belongs to the row it was shown on, so opening a row starts it clean (#3459).
  function clearEndFeedback() {
    endMessage.set(undefined);
    endErrors.set({});
  }
  function openEnd(row: ShareRow) {
    clearEndFeedback();
    editEndFor = row.granteeId;
    editEndBad = false;
    editEndLocal = row.ended ? '' : isoToLocalInput(row.endsAt);
    editEndIso = row.ended ? '' : (row.endsAt ?? '');
  }
  let editEndBad = $state(false);
  function onEditEnd(value: string, badInput = false) {
    editEndLocal = value;
    editEndIso = localInputToIso(value) ?? '';
    editEndBad = badInput || (value !== '' && editEndIso === '');
  }

  // ── Change role / revoke ─────────────────────────────────────────────────
  // Seeded from the SUBMITTED form when this render is an action result, the
  // way every other multi-form route here does it — otherwise the instance
  // captures the loader's pristine form and the server's message never lands
  // on the control that produced it.
  const initialRoleForm = untrack(
    () => (submittedForm<UpdateShareRoleForm>(form, 'updateShareRole') as UpdateShareRoleSuperform | null) ?? data.roleForm,
  );
  const { submitting: roleSubmitting, message: roleMessage, enhance: roleEnhance } = superForm<
    UpdateShareRoleForm, App.Superforms.Message, UpdateShareRoleForm
  >(initialRoleForm, {
    validators: zod4Client(updateShareRoleSchema),
    clearOnSubmit: 'none',
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => roleMessage, postFailureText({ kind: 'change', what: t('form.share-role.unconfirmed', 'the role was changed') })),
  });
  const roleError = $derived(scopedActionError<UpdateShareRoleForm>(form, 'updateShareRole', $roleMessage) ?? unconfirmedPostText($roleMessage));

  const initialRevokeForm = untrack(
    () => (submittedForm<RevokeShareForm>(form, 'revokeShare') as RevokeShareSuperform | null) ?? data.revokeForm,
  );
  const { submitting: revokeSubmitting, message: revokeMessage, enhance: revokeEnhance } = superForm<
    RevokeShareForm, App.Superforms.Message, RevokeShareForm
  >(initialRevokeForm, {
    validators: zod4Client(revokeShareSchema),
    clearOnSubmit: 'none',
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => revokeMessage, postFailureText({ kind: 'change', what: t('form.share-revoke.unconfirmed', 'access was removed') })),
  });
  const revokeError = $derived(scopedActionError<RevokeShareForm>(form, 'revokeShare', $revokeMessage) ?? unconfirmedPostText($revokeMessage));

  // Revoking removes someone's access to a memory and is not undoable from
  // here — it takes a second click, keyed on the grantee so one open confirm
  // cannot be submitted against a different row.
  let confirmRevokeFor = $state<string | null>(null);

  let pickerOpen = $state(false);
  let picked = $state<SearchUser | null>(null);

  // Already-shared users are filtered out of the picker: re-granting is not an
  // error the operator learns anything from, and the role dropdown on their
  // existing row is the control they actually want. Keyed on the grantee id,
  // never the handle — the same reason the table rows are.
  const sharedIds = $derived(new Set(rows.map((r) => r.granteeId)));

  const searchUsers = (query: string) => searchUsersPage(query, sharedIds);
  function onPick(user: SearchUser) {
    picked = user;
    // The stable id, never the handle — the mutation must not depend on a
    // display field that can change under it.
    createForm.update((c) => ({ ...c, granteeRef: user.id }), { taint: false });
    pickerOpen = false;
  }

  const inputClass =
    'rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white';
</script>

<svelte:head><title>{memory.name} · {t('memory-share.title', 'Sharing')} · {BRAND}</title></svelte:head>

<div class="space-y-6">
  <div>
    <h2 class="font-semibold text-zinc-900 dark:text-white">{t('memory-share.heading', 'Sharing')}</h2>
    <p class="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
      {t('memory-share.subhead', 'People you have given direct access to this memory.')}
    </p>
  </div>

  <!-- portal#2376: "not visible" and "not shareable" are exclusive notes in the same slot, so
       they share one region that is mounted whatever the viewer can see. -->
  <LiveRegion>
    {#if !canSeeShares}
      <!-- The server declined to return the list. Say that, rather than
           rendering an empty table — "nobody has access" is a claim about the
           memory, and this is a fact about the request.
           hrn:node:hadronmemory.com:hadron-portal:review:a-fallback-asserts-what-it-was-written-for -->
      <div class="rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        {t('memory-share.not-visible', 'Only the owner of this memory can see who it is shared with.')}
      </div>
    {:else if !memory.shareable}
      <!-- Shown rather than hiding the tab, so the reason has somewhere to
           live. `shareable` is the server's derived signal (#766) — the portal
           does not re-derive it from `class`, which would go stale the moment
           the server widened the rule. `class` and `isEncrypted` only pick the wording. -->
      <div class="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        {#if memory.isEncrypted}
          {t('memory-share.not-shareable-encrypted', 'This memory is encrypted, so it cannot be shared with individual people.')}
        {:else if memory.class === 'private'}
          {t('memory-share.not-shareable-private', 'Private memories cannot be shared.')}
        {:else}
          {t(
            'memory-share.not-shareable',
            'This memory cannot be shared with individual people. Direct sharing is available for personal memories; memories owned by an organization are reached through org membership and subscriptions instead.',
          )}
        {/if}
      </div>
    {/if}
  </LiveRegion>

  {#if canSeeShares}
    {#if roleError}
      <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{roleError}</div>
    {/if}
    {#if revokeError}
      <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{revokeError}</div>
    {/if}

    {#if rows.length === 0}
      <div class="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
        <p class="text-sm text-zinc-600 dark:text-zinc-400">
          {t('memory-share.empty', 'This memory is not shared with anyone yet.')}
        </p>
      </div>
    {:else}
      <DataTable
        {table}
        listKey="memory:shares"
        searchPlaceholder={t('memory-share.search', 'Search people…')}
        searchAriaLabel={t('memory-share.search', 'Search people…')}
        bind:globalFilter
      >
        {#snippet cell(cell, row)}
          {#if cell.column.id === 'granteeUrn'}
            <!-- A named entity carries its URN, so a reader can paste it into
                 the CLI or an MCP call. Null-by-contract renders as absent,
                 never as an empty chip
                 (hrn:node:hadronmemory.com:hadron-portal:review:render-urn). -->
            {#if row.granteeUrn}
              <Urn value={row.granteeUrn} type="user" size={8} />
            {:else}
              <span class="text-zinc-400">—</span>
            {/if}
          {:else if cell.column.id === 'endsAt'}
            <!-- #3342: an ended share is marked in words; the colour only backs the word up. -->
            {#if row.ended}
              <div class="flex flex-col">
                <span class="w-fit rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t('memory-share.ended', 'Ended')}</span>
                <span class="text-xs text-zinc-500 dark:text-zinc-400">{formatShareEnd(row.endsAt, dateLocale)}</span>
              </div>
            {:else if row.endsAt}
              <div>{formatShareEnd(row.endsAt, dateLocale)}</div>
            {:else}
              <span class="text-zinc-500 dark:text-zinc-400">{t('memory-share.ends.never', 'No end time')}</span>
            {/if}
          {:else if cell.column.id === 'role' && !canChange}
            {roleLabel(row.role)}
          {:else if cell.column.id === 'role'}
            <form method="POST" action="?/updateShareRole" use:roleEnhance class="flex items-center gap-2" novalidate>
              <input type="hidden" name="_kind" value="updateShareRole" />
              <input type="hidden" name="granteeRef" value={row.granteeRef} />
              <label class="sr-only" for="role-{row.granteeId}">
                {t('memory-share.role.label', 'Role')}
              </label>
              <select
                id="role-{row.granteeId}"
                name="role"
                value={row.role}
                disabled={$roleSubmitting}
                onchange={(e) => e.currentTarget.form?.requestSubmit()}
                class="min-w-0 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              >
                <option value="reader">{roleLabel('reader')}</option>
                <option value="writer">{roleLabel('writer')}</option>
              </select>
              <noscript><button type="submit" class="text-xs underline">{t('memory-share.role.apply', 'Apply')}</button></noscript>
            </form>
          {:else if cell.column.id === 'actions' && !canChange}
            <!-- No share-change control without write access. -->
          {:else if cell.column.id === 'actions'}
            {#if editEndFor === row.granteeId}
              <form method="POST" action="?/updateShareEnd" use:endEnhance class="flex min-w-48 flex-col gap-2" novalidate>
                <input type="hidden" name="_kind" value="updateShareEnd" />
                <input type="hidden" name="granteeRef" value={row.granteeRef} />
                <input type="hidden" name="endsAt" value={editEndIso} />
                <label class="text-xs font-medium text-zinc-700 dark:text-zinc-300" for="end-{row.granteeId}">
                  {row.ended ? t('memory-share.end.renew-label', 'New end time') : t('memory-share.end.label', 'End time')}
                </label>
                <input id="end-{row.granteeId}" name="endsAtLocal" type="datetime-local" value={editEndLocal}
                  oninput={(e) => onEditEnd(e.currentTarget.value, e.currentTarget.validity.badInput)}
                  onkeyup={(e) => onEditEnd(e.currentTarget.value, e.currentTarget.validity.badInput)}
                  onblur={(e) => onEditEnd(e.currentTarget.value, e.currentTarget.validity.badInput)}
                  aria-describedby={editEndBad || endError ? `end-zone-${row.granteeId} end-msg-${row.granteeId}` : `end-zone-${row.granteeId}`}
                  aria-invalid={editEndBad || endError ? 'true' : undefined}
                  class="{inputClass} py-1" />
                <p id="end-zone-{row.granteeId}" class="text-xs text-zinc-500 dark:text-zinc-400">
                  {t('memory-share.end.zone', 'Time zone: {zone}', { zone: tzName })}
                </p>
                {#if editEndBad}
                  <p id="end-msg-{row.granteeId}" role="alert" class="text-xs text-red-700 dark:text-red-300">{badEndText}</p>
                {:else if endError}
                  <p id="end-msg-{row.granteeId}" role="alert" class="text-xs text-red-700 dark:text-red-300">{endError}</p>
                {/if}
                <div class="flex flex-wrap items-center gap-2">
                  <button type="submit" disabled={$endSubmitting || editEndBad}
                    class="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
                    {t('memory-share.end.save', 'Save')}
                  </button>
                  {#if row.endsAt}
                    <button type="submit" name="clear" value="true" disabled={$endSubmitting}
                      class="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                      {t('memory-share.end.clear', 'Clear')}
                    </button>
                  {/if}
                  <button type="button" onclick={() => (editEndFor = null)}
                    class="text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">
                    {t('memory-share.end.cancel', 'Cancel')}
                  </button>
                </div>
              </form>
            {:else if confirmRevokeFor === row.granteeId}
              <form method="POST" action="?/revokeShare" use:revokeEnhance class="flex items-center gap-2" novalidate>
                <input type="hidden" name="_kind" value="revokeShare" />
                <input type="hidden" name="granteeRef" value={row.granteeRef} />
                <span class="text-xs text-zinc-500">{t('memory-share.revoke.confirm', 'Remove access?')}</span>
                <button type="submit" disabled={$revokeSubmitting}
                  class="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50">
                  {t('memory-share.revoke.yes', 'Remove')}
                </button>
                <button type="button" onclick={() => (confirmRevokeFor = null)}
                  class="text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">
                  {t('memory-share.revoke.cancel', 'Cancel')}
                </button>
              </form>
            {:else}
              <!-- #1020: "Remove access" lives in the row's ⋯ menu; picking it
                   still expands the inline confirm above, in place. -->
              <NodeActionsMenu
                actions={[
                  { id: 'end', label: row.ended ? t('memory-share.end.renew', 'Renew') : t('memory-share.end.change', 'Change end time') },
                  { id: 'revoke', label: t('memory-share.revoke', 'Remove access'), danger: true },
                ]}
                onselect={(id) => (id === 'end' ? openEnd(row) : (confirmRevokeFor = row.granteeId))}
                label={t('memory-share.actions.label', 'Actions for {name}', { name: row.grantee })}
                fixed
                compact
              />
            {/if}
          {:else if cell.column.id === 'grantedBy'}
            <!-- @copilot on #839: the grantor is a referenced entity on this
                 view as much as the grantee is, and the query already selects
                 its URN — so it carries one too
                 (hrn:node:hadronmemory.com:hadron-portal:review:render-urn).
                 Null renders as absent, never as an empty chip. -->
            <!-- portal#2509: the PartyLabel containment stack (#2506): a bounded
                 column, a truncating name, and a per-chip wrapper so the Urn
                 chip truncates itself. No overflow clip (#2413): a clipping
                 ancestor cuts the copy buttons' focus ring. -->
            <div class="flex max-w-full min-w-0 flex-col">
              <span class="truncate" title={cellTitle(row.grantedBy)}>{cellText(row.grantedBy)}</span>
              {#if row.grantorUrn}
                <span class="block max-w-full min-w-0"><Urn value={row.grantorUrn} type="user" size={8} compact /></span>
              {/if}
            </div>
          {:else if cell.column.id === 'granted'}
            <div class="truncate">{cellText(row.granted, fmt.granted)}</div>
          {:else}
            <div class="truncate">{cellText(cell.getValue())}</div>
          {/if}
        {/snippet}
      </DataTable>
    {/if}

    {#if memory.shareable && canChange}
      <section class="max-w-lg">
        <h3 class="mb-3 text-sm font-medium text-zinc-900 dark:text-white">
          {t('memory-share.add.heading', 'Share with someone')}
        </h3>
        <form method="POST" action="?/createShare" use:createEnhance
          class="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900" novalidate>
          <input type="hidden" name="_kind" value={$createForm._kind} />
          <input type="hidden" name="granteeRef" value={$createForm.granteeRef} />

          {#if createError}
            <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{createError}</div>
          {/if}

          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick={() => (pickerOpen = true)} aria-haspopup="dialog" aria-expanded={pickerOpen}
              aria-describedby={createError ? undefined : 'share-picker-hint'}
              class="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-left text-sm text-zinc-900 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:hover:bg-zinc-800">
              {#if picked}
                {userLabel(picked)}
              {:else}
                {t('memory-share.add.choose', 'Choose a person…')}
              {/if}
            </button>
            <label class="sr-only" for="newShareRole">{t('memory-share.role.label', 'Role')}</label>
            <select id="newShareRole" name="role" bind:value={$createForm.role} class={inputClass}>
              <option value="reader">{roleLabel('reader')}</option>
              <option value="writer">{roleLabel('writer')}</option>
            </select>
            <button type="submit" disabled={!$createForm.granteeRef || $createSubmitting || newEndBad}
              class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
              {$createSubmitting ? t('memory-share.add.sharing', 'Sharing…') : t('memory-share.add.submit', 'Share')}
            </button>
          </div>
          <div class="space-y-1">
            <label class="block text-sm font-medium text-zinc-900 dark:text-white" for="newShareEnd">
              {t('memory-share.add.end', 'End time')}
            </label>
            <input type="hidden" name="endsAt" value={$createForm.endsAt ?? ''} />
            <input id="newShareEnd" name="endsAtLocal" type="datetime-local" value={newEndLocal}
              oninput={(e) => onNewEnd(e.currentTarget.value, e.currentTarget.validity.badInput)}
              onkeyup={(e) => onNewEnd(e.currentTarget.value, e.currentTarget.validity.badInput)}
              onblur={(e) => onNewEnd(e.currentTarget.value, e.currentTarget.validity.badInput)}
              aria-describedby={newEndBad ? 'share-end-hint share-end-bad' : 'share-end-hint'}
              aria-invalid={newEndBad ? 'true' : undefined} class={inputClass} />
            {#if newEndBad}
              <p id="share-end-bad" role="alert" class="text-xs text-red-700 dark:text-red-300">{badEndText}</p>
            {/if}
            <p id="share-end-hint" class="text-xs text-zinc-500 dark:text-zinc-400">
              {t('memory-share.add.end-hint', 'Optional. Leave it empty and the access has no end. Time zone: {zone}', { zone: tzName })}
            </p>
          </div>
          <p id="share-picker-hint" class="text-xs text-zinc-500 dark:text-zinc-400">
            {t('memory-share.add.hint', 'Search by full email address or handle. A reader can read this memory; a writer can also change it.')}
          </p>
        </form>
      </section>
    {/if}
  {/if}
</div>

<SelectUser bind:open={pickerOpen} search={searchUsers} onselect={onPick} />
