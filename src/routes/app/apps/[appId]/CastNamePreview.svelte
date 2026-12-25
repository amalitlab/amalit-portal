<!--
  portal#3308 — what the cast would do with the name typed, shown under the Name field.

  A cast is permanent and stores the name exactly as typed. The server says the name the cast would
  take and warns when it is all lower or all upper case (hadron-server#1620, hrn:node:hadronmemory.com:specs:cor:agt:020:02), so the
  person can still change it before the cast. The text is the server's own; nothing is re-cased or
  judged here.

  The preview is only ever an aid. It renders no input and no button, it asks the cast's own
  endpoint with the cast's own team choice, and a preview that fails, hangs or cannot be asked
  shows NOTHING: no error, no warning made up. The cast goes on either way.

  The region is always mounted and only its content comes and goes (portal#2344).
-->
<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { splitAt, t } from '$lib/i18n/t';

  let { appId, agentId, name, reporting, reportsTo }: {
    appId: string;
    agentId: string;
    name: string;
    /** The cast's reporting choice: `none` (No team) or `head`. */
    reporting: string;
    reportsTo: string;
  } = $props();

  /** Typing pauses this long before the server is asked. */
  const DEBOUNCE_MS = 400;

  // `forName` is the name this answer was asked for; it is shown only while that is still the name typed,
  // so a line about `steve` never stays up over `steve1` while the next answer is on its way.
  type Shown = { forName: string; name: string; warning: string | null } | null;
  let shown = $state<Shown>(null);

  // The cast's own rule: an agent, a name, and a complete team choice. Without them the cast
  // would be refused, so the preview is not asked.
  // A value the form has not seeded yet reads as empty, not as a crash.
  const agent = $derived((agentId ?? '').trim());
  const typedName = $derived((name ?? '').trim());
  const choice = $derived(reporting ?? '');
  const head = $derived((reportsTo ?? '').trim());
  const askable = $derived(agent !== '' && typedName !== '' && (choice === 'none' || (choice === 'head' && head !== '')));

  $effect(() => {
    if (!askable) {
      shown = null;
      return;
    }
    const query = new URLSearchParams({ agentId: agent, name: typedName, reporting: choice, reportsTo: head });
    const url = `/app/apps/${encodeURIComponent(appId)}/cast-preview?${query}`;
    const typed = typedName;
    const ctl = new AbortController();
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, { signal: ctl.signal });
        const body = (await res.json()) as { kind?: string; name?: unknown; nameWarning?: unknown };
        if (!current) return;
        shown =
          res.ok && body.kind === 'ok' && typeof body.name === 'string'
            ? { forName: typed, name: body.name, warning: typeof body.nameWarning === 'string' && body.nameWarning !== '' ? body.nameWarning : null }
            : null;
      } catch {
        // Aborted, offline or unreadable: show nothing. The cast is not waiting on this.
        if (current) shown = null;
      }
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      ctl.abort();
    };
  });
</script>

<!-- One line plus its 4px gap is reserved (min-h-6, pt-1: LiveRegion drops its margin while idle, so the gap is padding) so the help text under the field does not jump when a preview without a warning appears (portal#3632); a warning adds a second line by design;
     the Name input names this region in its aria-describedby. -->
<LiveRegion id="castNamePreview" data-testid="cast-name-preview" class="min-h-6 pt-1">
  {#if shown && shown.forName === typedName}
    {@const [before, after] = splitAt(t('app.staff.cast.preview.name', 'This worker will be called {name}'), 'name')}
    <p class="text-sm text-zinc-900 dark:text-white">
      {before}<span class="font-medium break-all" translate="no">{shown.name}</span>{after}
    </p>
    {#if shown.warning}
      <!-- The server's words stay as it sent them; "Note:" keeps the warning from being colour alone. -->
      <p class="mt-1 text-xs text-amber-800 dark:text-amber-200">{t('app.staff.cast.preview.note', 'Note:')} {shown.warning}</p>
    {/if}
  {/if}
</LiveRegion>
