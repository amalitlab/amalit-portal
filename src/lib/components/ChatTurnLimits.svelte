<script lang="ts">
  // portal#3037 (hadron-server#6103, hrn:node:hadronmemory.com:specs:cor:cht:020:01): the user wants to say how much of a chat turn this Agent or App
  // lets through, lower than the platform allows. Seven optional limits; an empty field sets none here. The platform maximum is
  // shown only where the server exposes it (`chatTurnLimitMaximums`), never copied into the portal. The lower of the Agent's and
  // the App's value applies (QDE = A). Only the one setting is sent: the server replaces the whole object, so the save (portal#3511) merges
  // the fields this form changed over what is stored, and keeps every other key as it is. Nothing at all left clears it. The server's
  // gate decides who may write and its BAD_USER_INPUT names the field it refused (`extensions.field`), shown against that field.
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { enhance } from '$app/forms';
  import { beginWrite, clearRecovery, failWrite, isUncertainResult, recoveryOf, settleWriteOutcome } from '$lib/write-recovery.svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { t } from '$lib/i18n/t';
  import { CHAT_TURN_LIMIT_KEYS, parseChatTurnLimitsForm, readChatTurnLimits, wasField, type ChatTurnLimitKey, type ChatTurnLimits } from '$lib/chat-turn-limits';

  let { ownerId, settings, maximums = null, action, embedded = false, locale = 'en' }: {
    /** Whose limits these are (the Agent's or the App's id); a reused control starts clean when it changes. */
    ownerId: string;
    /** `chatTurnLimits` as the server returned it. */
    settings: unknown;
    /** `chatTurnLimitMaximums` as the server returned it, or null when it is not exposed. */
    maximums?: unknown;
    /** The form action that saves it, e.g. `?/updateChatTurnLimits`. */
    action: string;
    /** Inside a titled section: that heading is the title, so none is drawn here. */
    embedded?: boolean;
    /** The locale a number is written in (a BCP 47 tag). The page declares `en` (`app.html`) and `t()` has no other language yet, so that is the default: the same on the server and in the browser, never the runtime's own. */
    locale?: string;
  } = $props();

  const saved = $derived(readChatTurnLimits(settings));
  const max = $derived(readChatTurnLimits(maximums));
  const canonical = (v: ChatTurnLimits) => JSON.stringify(CHAT_TURN_LIMIT_KEYS.map((k) => v[k] ?? null));
  const savedKey = $derived(canonical(saved));
  const recoveryKey = $derived(`chat-turn-limits:${ownerId}`);
  const recovery = $derived(recoveryOf(recoveryKey));
  const locked = $derived(recovery !== undefined);

  // Derived, not computed once: the copy follows the language the way the rest of the page does (portal#3511).
  const labels = $derived<Record<ChatTurnLimitKey, { label: string; unit: string }>>({
    inputChars: { label: t('chat-turn-limits.input-chars', 'Longest message'), unit: t('chat-turn-limits.unit.characters', 'characters') },
    historyMessages: { label: t('chat-turn-limits.history-messages', 'Earlier messages kept'), unit: t('chat-turn-limits.unit.messages', 'messages') },
    historyChars: { label: t('chat-turn-limits.history-chars', 'Earlier text kept'), unit: t('chat-turn-limits.unit.characters', 'characters') },
    outputTokens: { label: t('chat-turn-limits.output-tokens', 'Longest reply'), unit: t('chat-turn-limits.unit.tokens', 'tokens') },
    judgeOutputTokens: { label: t('chat-turn-limits.judge-output-tokens', 'Longest judge reply'), unit: t('chat-turn-limits.unit.tokens', 'tokens') },
    modelCallMs: { label: t('chat-turn-limits.model-call-ms', 'Time for one model call'), unit: t('chat-turn-limits.unit.ms', 'milliseconds') },
    requestMs: { label: t('chat-turn-limits.request-ms', 'Time for one turn'), unit: t('chat-turn-limits.unit.ms', 'milliseconds') },
  });
  // The server stores times in milliseconds, so the field takes milliseconds; a time maximum is also said in seconds (portal#3511).
  const TIME_KEYS: readonly ChatTurnLimitKey[] = ['modelCallMs', 'requestMs'];
  // The seconds text is the language's own: the whole phrase is one `t()` key, so its words and their order are the locale's, and the number is written the way the locale writes it (portal#3520).
  const maximumText = (k: ChatTurnLimitKey) => {
    const n = max[k];
    if (n === undefined) return '';
    if (!TIME_KEYS.includes(k)) return String(n);
    const seconds = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1000);
    return t('chat-turn-limits.maximum-time', '{ms} ({seconds} s)', { ms: n, seconds });
  };

  // The typed text per field, kept only while it differs from the saved value, so a reused control follows the loader again.
  let draft = $state<Partial<Record<ChatTurnLimitKey, string>>>({});
  const textOf = (k: ChatTurnLimitKey) => draft[k] ?? (saved[k] === undefined ? '' : String(saved[k]));
  const changed = $derived(CHAT_TURN_LIMIT_KEYS.some((k) => textOf(k).trim() !== (saved[k] === undefined ? '' : String(saved[k]))));
  let saving = $state(false);
  let feedback = $state<{ kind: 'ok' | 'info' | 'error'; text: string } | null>(null);
  let fieldErrors = $state<Partial<Record<ChatTurnLimitKey, string>>>({});
  let seenOwner: string | undefined;
  let seeded = false;
  let gen = 0;
  $effect.pre(() => {
    const id = ownerId;
    if (!seeded) { seeded = true; seenOwner = id; return; }
    if (id === seenOwner) return;
    seenOwner = id;
    gen++;
    draft = {};
    saving = false;
    feedback = null;
    fieldErrors = {};
  });
  $effect(() => {
    if (recovery?.phase === 'stale' && savedKey === recovery.value) clearRecovery(recoveryKey);
  });

  const failed = t('chat-turn-limits.error.failed', 'Not saved. Try again.');
  const submit: SubmitFunction = ({ formData, cancel }) => {
    const mine = gen;
    const owner = ownerId;
    const key = recoveryKey;
    const check = parseChatTurnLimitsForm(formData);
    // What each field showed when the page loaded, so the server side changes only what this person edited and leaves what another client set.
    for (const k of CHAT_TURN_LIMIT_KEYS) formData.set(wasField(k), saved[k] === undefined ? '' : String(saved[k]));
    // A value the server would refuse for its shape is not sent: the reason is shown against its field.
    if (!check.ok) { fieldErrors = check.errors; feedback = null; cancel(); return; }
    const written = canonical(check.value ?? {});
    // Text that differs but means the value already saved (0500 for 500) is not a change: nothing is sent (portal#3520).
    if (written === savedKey) { draft = {}; feedback = { kind: 'info', text: t('chat-turn-limits.unchanged', 'No changes to save.') }; cancel(); return; }
    const token = beginWrite(key, written);
    saving = true;
    feedback = null;
    fieldErrors = {};
    return async ({ result, update }) => {
      // An expired sign-in comes back as a redirect to sign-in: follow it, it is not a failed save.
      if (result.type === 'redirect') {
        failWrite(key, token);
        if (mine === gen) saving = false;
        await update();
        return;
      }
      const uncertain = isUncertainResult(result);
      if (result.type === 'success' || uncertain) {
        // The server answers with the object the setting holds after the save (the merge, with what another client set meanwhile), so the
        // reload is checked against that and not against this form's own reading (portal#3520).
        const answer = result.type === 'success' ? (result.data as { chatTurnLimits?: unknown; chatTurnLimitsUnchanged?: boolean } | undefined) : undefined;
        const held = answer && 'chatTurnLimits' in answer ? canonical(readChatTurnLimits(answer.chatTurnLimits)) : written;
        if (mine === gen) {
          saving = false;
          draft = {};
          feedback = uncertain ? null
            : answer?.chatTurnLimitsUnchanged ? { kind: 'info', text: t('chat-turn-limits.unchanged', 'No changes to save.') }
            : { kind: 'ok', text: t('chat-turn-limits.saved', 'Saved.') };
        }
        await settleWriteOutcome(key, token, held, mine === gen, () => (ownerId === owner ? savedKey : undefined), uncertain);
        return;
      }
      failWrite(key, token);
      if (mine !== gen) return;
      saving = false;
      const data = result.type === 'failure' ? (result.data as { chatTurnLimitsError?: string; chatTurnLimitsFields?: Partial<Record<ChatTurnLimitKey, string>> } | undefined) : undefined;
      fieldErrors = data?.chatTurnLimitsFields ?? {};
      feedback = { kind: 'error', text: data?.chatTurnLimitsError ?? (Object.keys(fieldErrors).length > 0 ? '' : failed) };
    };
  };
  const id = (k: string) => `chatTurnLimit-${k}`;
</script>

<section class="max-w-lg" aria-labelledby={embedded ? undefined : 'chatTurnLimitsHeading'}>
  {#if !embedded}
    <h2 id="chatTurnLimitsHeading" class="mb-2 font-semibold text-zinc-900 dark:text-white">{t('chat-turn-limits.heading', 'Chat limits')}</h2>
  {/if}
  <form method="POST" {action} use:enhance={submit} novalidate
    class="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
    <p class="text-sm text-zinc-500">
      {t('chat-turn-limits.rule', 'The lower of the Agent’s and the App’s value applies, and never more than the platform maximum. A field left empty sets no limit here.')}
    </p>
    {#each CHAT_TURN_LIMIT_KEYS as k (k)}
      <div class="space-y-1">
        <label for={id(k)} class="block text-sm font-medium text-zinc-900 dark:text-white">{labels[k].label}</label>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <input type="text" inputmode="numeric" autocomplete="off" name={k} id={id(k)}
            aria-describedby={fieldErrors[k] ? `${id(k)}Help ${id(k)}Error` : `${id(k)}Help`}
            aria-invalid={fieldErrors[k] ? 'true' : undefined} disabled={saving || locked} value={textOf(k)}
            oninput={(e) => { draft = { ...draft, [k]: e.currentTarget.value }; feedback = null; if (fieldErrors[k]) fieldErrors = { ...fieldErrors, [k]: undefined }; }}
            class="w-36 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
          <p id={`${id(k)}Help`} class="text-sm text-zinc-500">
            {labels[k].unit}{#if max[k] !== undefined}{' · '}{t('chat-turn-limits.maximum', 'Platform maximum {n}', { n: maximumText(k) })}{/if}
          </p>
        </div>
        <p id={`${id(k)}Error`} role="alert" class="text-sm text-red-600 dark:text-red-400" hidden={!fieldErrors[k]}>{fieldErrors[k] ?? ''}</p>
      </div>
    {/each}
    <LiveRegion>
      {#if feedback?.kind === 'ok'}
        <p class="text-sm text-emerald-600 dark:text-emerald-400">{feedback.text}</p>
      {:else if feedback?.kind === 'info'}
        <p class="text-sm text-zinc-500">{feedback.text}</p>
      {:else if feedback?.kind === 'error' && feedback.text}
        <p role="alert" class="text-sm text-red-600 dark:text-red-400">{feedback.text}</p>
      {/if}
    </LiveRegion>
    <LiveRegion>
      {#if recovery?.uncertain && recovery.phase !== 'stale'}
        <p class="text-sm text-zinc-500">{t('chat-turn-limits.unconfirmed', 'Couldn’t confirm the save; checking…')}</p>
      {/if}
    </LiveRegion>
    {#if recovery?.phase === 'stale'}
      <div role="alert" class="space-y-2 text-sm text-red-600 dark:text-red-400">
        <p>{recovery.uncertain
          ? recovery.reloaded
            ? t('chat-turn-limits.stale-unconfirmed-reloaded', 'Couldn’t confirm the save. The page reloaded and shows the values now stored, which may not include your change. Check them before relying on what it shows.')
            : t('chat-turn-limits.stale-unconfirmed', 'Couldn’t confirm the save, and this page could not reload. Reload the page before relying on what it shows.')
          : recovery.reloaded
            ? t('chat-turn-limits.stale-reloaded', 'The page reloaded and shows other values than the ones you saved, so they may have been changed since. Check them before relying on what it shows.')
            : t('chat-turn-limits.stale', 'Saved, but this page could not reload and may be out of date. Reload the page before relying on what it shows.')}</p>
        <button type="button" onclick={() => location.reload()} class="rounded-lg border border-zinc-300 px-3 py-1 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">{t('chat-turn-limits.reload', 'Reload')}</button>
      </div>
    {/if}
    <button type="submit" disabled={saving || locked || !changed} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50">
      {saving ? t('chat-turn-limits.saving', 'Saving…') : t('chat-turn-limits.save', 'Save')}
    </button>
  </form>
</section>
