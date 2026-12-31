<script lang="ts" generics="T extends RowData">
  // GitHub-style saved-views tab strip (spec 020 follow-up). A horizontal,
  // scrollable strip of view tabs over the shared viewController. The active
  // tab carries a ▾ menu (rename/duplicate/set-default/delete) rendered as a
  // fixed-position popover so it isn't clipped by the strip's overflow; Save /
  // Reset surface as prominent buttons when the view is modified.
  import { onMount, tick, untrack } from 'svelte';
  import { consumeEscapeAtDialog, dialogEscapeFallback } from '$lib/a11y/dialog-escape';
  import type { PortalTable } from '$lib/table/features';
  import type { RowData } from '@tanstack/table-core';
  import { createViewController } from '$lib/table/viewController.svelte';
  import { localStorageViewStore } from '$lib/table/localStorageViewStore';
  import { type ViewStore, ViewStorageError } from '$lib/table/viewStore';
  import { savedViewsStrings as s } from '$lib/i18n/saved-views-strings';
  import { activeViewNameChannel } from './active-view-name.svelte';

  let {
    table,
    listKey,
    store = localStorageViewStore,
    initialColumnsOnly = false,
    bordered = true,
    class: klass = '',
    oninit,
  }: {
    // Generic over the row type: TanStack v9 declares `TData` invariant
    // (`in out`), so `PortalTable<Row>` no longer widens to `PortalTable<any>`.
    table: PortalTable<T>;
    listKey: string;
    store?: ViewStore;
    initialColumnsOnly?: boolean;
    /** Draw the bottom rule under the strip. Off when the strip shares a row
     *  with other toolbar controls (e.g. NodeList merges it with Columns). */
    bordered?: boolean;
    /** Extra classes for the root strip (e.g. `min-w-0 flex-1` to share a row). */
    class?: string;
    /** Fired once per mount, when the strip's initial view resolution settles:
     *  `true` when a stored view was applied, `false` when init ended without
     *  one (nothing stored, storage that degraded to no views, or an apply
     *  that threw — `activeId != null` is exactly "a view was applied":
     *  viewController.init sets it only AFTER applyView returns, so a thrown
     *  apply leaves it null and rejects init, which run() catches and this
     *  still fires `false`). It can fire after the strip has unmounted (the
     *  promise outlives the component), so an owner whose `false` has side
     *  effects guards them at the sink — LazyNodesBrowser's handler checks
     *  its own `alive`, pinned by its client tests. An owner that skipped
     *  its own first read on the promise of a view (#2713 item 9) restores
     *  that read on `false`. */
    oninit?: (applied: boolean) => void;
  } = $props();

  const ctrl = untrack(() => createViewController({ table, listKey, store, initialColumnsOnly }));

  // #3770: the frame's closed toggle names the applied view. Read from the controller, so a rename or a delete is
  // followed and a stale name never stays; cleared when the strip goes away.
  const viewName = activeViewNameChannel();
  $effect(() => {
    if (viewName) viewName.name = ctrl.activeView?.name ?? null;
  });
  $effect(() => () => {
    if (viewName) viewName.name = null;
  });

  // Default view first (GitHub puts the default leftmost); sort is stable for the rest.
  const sortedViews = $derived([...ctrl.views].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)));

  let error = $state<string | null>(null);
  async function run(action: Promise<unknown> | void) {
    try {
      await action;
      error = null;
    } catch (e) {
      error = e instanceof ViewStorageError ? e.message : s.updateError();
    }
  }

  onMount(() => {
    // The outcome is reported once the error handling has settled, so an
    // owner that held its first read for this init hears `false` on every
    // way down — no view stored, or a resolution that failed partway.
    void run(ctrl.init()).then(() => oninit?.(ctrl.activeId != null));
  });

  // ── Active-view ▾ menu (fixed-position popover, anchored to the caret) ──
  let menuOpen = $state(false);
  let menuPos = $state({ top: 0, left: 0 });
  let caretEl = $state<HTMLButtonElement>();
  let menuEl = $state<HTMLDivElement>();
  const MENU_W = 176; // w-44
  // A plain stable object (never spread) so the close closure stays live
  // (hrn:node:hadronmemory.com:hadron-portal:review:preserve-getters-when-wrapping-options).
  const menuEscape = { close: () => { menuOpen = false; } };

  function toggleMenu() {
    if (menuOpen) {
      menuOpen = false;
      return;
    }
    const r = caretEl?.getBoundingClientRect();
    if (r) menuPos = { top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - MENU_W - 8)) };
    menuOpen = true;
  }

  $effect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuEl && !menuEl.contains(t) && caretEl && !caretEl.contains(t)) menuOpen = false;
    };
    const close = () => (menuOpen = false);
    const timer = setTimeout(() => document.addEventListener('click', onClick), 0);
    window.addEventListener('scroll', close, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', onClick);
      window.removeEventListener('scroll', close, true);
    };
  });

  // Naming a view happens in an inline field, not window.prompt() (Holger, 2026-12-30: "+ New view" did not respond).
  // A browser may suppress native dialogs: an embedded one (Orca's), one that offered "prevent this page from creating
  // more dialogs", a sandboxed frame. prompt() then returns null at once and the click does nothing at all.
  let naming = $state<{ mode: 'new' } | { mode: 'rename'; id: string } | null>(null);
  let nameValue = $state('');
  let nameInput = $state<HTMLInputElement>();
  let newViewButton = $state<HTMLButtonElement>();

  async function startNaming(next: { mode: 'new' } | { mode: 'rename'; id: string }, initial: string) {
    naming = next;
    nameValue = initial;
    await tick();
    nameInput?.focus();
    nameInput?.select();
  }

  function startNewView() {
    void startNaming({ mode: 'new' }, '');
  }

  function renameActive() {
    menuOpen = false;
    const a = ctrl.activeView;
    if (!a) return;
    void startNaming({ mode: 'rename', id: a.id }, a.name);
  }

  async function endNaming() {
    naming = null;
    nameValue = '';
    await tick();
    newViewButton?.focus();
  }

  function submitName(e: SubmitEvent) {
    e.preventDefault();
    const name = nameValue.trim();
    if (!naming || !name) return;
    const current = naming;
    void endNaming();
    run(current.mode === 'new' ? ctrl.saveAs(name) : ctrl.rename(current.id, name));
  }

  function nameKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      void endNaming();
    }
  }

  function deleteActive() {
    menuOpen = false;
    const a = ctrl.activeView;
    if (a && window.confirm(s.confirmDelete(a.name))) run(ctrl.remove(a.id));
  }

  function menuAction(fn: () => Promise<unknown> | void) {
    menuOpen = false;
    run(fn());
  }

  const menuItem =
    'block w-full rounded px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800';
  // #858 — `whitespace-nowrap` on the tab itself, not only `truncate` on the
  // label span. The ACTIVE tab also holds a modified dot and a caret button, and
  // those are the children that could drop onto a second line; the label is
  // already capped by `truncate` inside `max-w-[14rem]`, so this adds no width.
  const tabBase =
    'flex shrink-0 max-w-[14rem] items-center gap-1 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition';
  const activeTab = 'border-indigo-500 text-indigo-600 dark:text-indigo-400';
  const inactiveTab =
    'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200';
</script>

<div data-testid="view-tabs" class="flex flex-wrap items-center gap-2 {bordered ? 'border-b border-zinc-200 dark:border-zinc-800' : ''} {klass}">
  <!-- Scrollable tab strip -->
  <div data-testid="view-tabs-strip" class="flex min-w-[10rem] flex-1 items-center gap-1 overflow-x-auto">
    <!-- The built-in tab is always first and always there: once any view is saved it is the only way back to the
         list's own arrangement (Holger, 2026-12-31). It has no ▾ menu: nothing about it can be renamed or deleted. -->
    {#if ctrl.activeId == null}
      <div data-testid="view-tab-built-in" class="{tabBase} {activeTab}">
        <span class="truncate">{s.builtIn()}</span>
      </div>
    {:else}
      <button type="button" data-testid="view-tab-built-in" onclick={() => run(ctrl.selectBuiltIn())} class="{tabBase} {inactiveTab}">
        <span class="truncate">{s.builtIn()}</span>
      </button>
    {/if}
    {#each sortedViews as v (v.id)}
      {#if v.id === ctrl.activeId}
        <div class="{tabBase} {activeTab}" title={v.name}>
          <span class="truncate">{v.name}</span>
          {#if ctrl.isModified}
            <!-- #3116: the bullet is decoration; the words are what a screen reader gets.
                 `relative` keeps the absolute sr-only text inside the scrolling strip. -->
            <span class="relative" title={s.unsavedChanges()}>
              <span aria-hidden="true" class="text-amber-800 dark:text-amber-500">•</span>
              <span class="sr-only">{s.unsavedChanges()}</span>
            </span>
          {/if}
          <button
            bind:this={caretEl}
            type="button"
            aria-label={s.actionsLabel()}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onclick={toggleMenu}
            class="ml-0.5 rounded px-1 text-xs text-zinc-400 hover:bg-zinc-200 hover:text-zinc-600 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
          >▾</button>
        </div>
      {:else}
        <button
          type="button"
          title={v.name}
          onclick={() => run(ctrl.select(v.id))}
          class="{tabBase} {inactiveTab}"
        >
          <span class="truncate">{v.name}</span>
        </button>
      {/if}
    {/each}
  </div>

  <!-- Save / Reset surface as buttons when the active view is modified -->
  {#if ctrl.activeView && ctrl.isModified}
    <button type="button" onclick={() => ctrl.reset()}
      class="shrink-0 rounded-md px-3 py-1 text-sm text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200">{s.reset()}</button>
    <button type="button" onclick={() => run(ctrl.save())}
      class="shrink-0 rounded-md bg-indigo-600 px-3 py-1 text-sm font-medium text-white hover:bg-indigo-700">{s.save()}</button>
  {/if}

  {#if naming}
    <form data-testid="view-name-form" class="flex shrink-0 items-center gap-2" onsubmit={submitName}>
      <input
        bind:this={nameInput}
        bind:value={nameValue}
        onkeydown={nameKeydown}
        type="text"
        aria-label={naming.mode === 'new' ? s.namePrompt() : s.renamePrompt()}
        placeholder={s.namePrompt()}
        maxlength="80"
        class="w-44 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-sm text-zinc-900 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-400"
      />
      <button type="submit" disabled={!nameValue.trim()}
        class="rounded-md bg-indigo-600 px-3 py-1 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">{s.save()}</button>
      <button type="button" onclick={() => void endNaming()}
        class="rounded-md px-2 py-1 text-sm text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200">{s.cancel()}</button>
    </form>
  {:else}
    <button
      bind:this={newViewButton}
      type="button"
      onclick={startNewView}
      class="shrink-0 rounded-md px-3 py-1.5 text-sm font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
    >{s.newView()}</button>
  {/if}

  {#if error}
    <span class="shrink-0 text-xs text-red-600 dark:text-red-400">{error}</span>
  {/if}
</div>

<!-- Active-view ▾ menu — fixed so the strip's overflow can't clip it -->
{#if menuOpen && ctrl.activeView}
  <!-- The menu owns Escape wherever focus sits (#1584, #1587 review): it
       consumes at its OWN element for a focus inside (the dialog's bubble
       handler would outrank a document listener), and — because nothing
       moves focus into the menu on open, so the opener's focus stays on the
       CARET — it also arms the shared CAPTURE fallback. The armed stack
       makes the layer opened last the topmost, so the menu resolves the key
       at window-capture for a focus on the caret, on another picker
       control, or on <body>, before any dialog element handler can bubble.
       The element exists only while open, so the fallback rides the same
       lifetime. -->
  <div
    bind:this={menuEl}
    role="menu"
    tabindex="-1"
    use:dialogEscapeFallback={menuEscape}
    onkeydown={(event) => consumeEscapeAtDialog(event, menuEscape)}
    class="fixed z-30 w-44 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
    style="top: {menuPos.top}px; left: {menuPos.left}px;"
  >
    <button type="button" role="menuitem" class={menuItem} onclick={renameActive}>{s.rename()}</button>
    <button type="button" role="menuitem" class={menuItem} onclick={() => menuAction(() => ctrl.duplicate(ctrl.activeView!.id))}>{s.duplicate()}</button>
    <button type="button" role="menuitem" class={menuItem} disabled={ctrl.activeView.isDefault} onclick={() => menuAction(() => ctrl.setDefault(ctrl.activeView!.id))}>{s.setDefault()}</button>
    <button type="button" role="menuitem" class="{menuItem} text-red-600 dark:text-red-400" onclick={deleteActive}>{s.remove()}</button>
  </div>
{/if}
