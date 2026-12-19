<script lang="ts">
  import { passkeyConfirmationStrings as s } from '$lib/i18n/passkey-confirmation-strings';
  import { passkeyRegisterUrl } from '$lib/passkey-register-url';
  import type { PasskeyAct, PasskeyConfirmation } from '$lib/passkey-confirmation';

  /**
   * portal#3312 — an act the server asked a passkey for, shown as NOT done. The ceremony link comes from the server's
   * own answer; a person with no passkey is sent to the server's registration page.
   */
  let { confirmation, act, testid = 'passkey-confirmation' }: {
    confirmation: PasskeyConfirmation;
    act: PasskeyAct;
    testid?: string;
  } = $props();
  const registerUrl = passkeyRegisterUrl();

  const linkClass = 'font-medium underline underline-offset-2';
</script>

<div
  role="status"
  data-testid={testid}
  data-kind={confirmation.kind}
  class="max-w-3xl rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
>
  {#if confirmation.kind === 'pending'}
    <p class="font-semibold">{s.pendingHeading()}</p>
    <p class="mt-1">{s.pending(act)}</p>
    {#if confirmation.ceremonyUrl}
      <p class="mt-2">
        <a href={confirmation.ceremonyUrl} target="_blank" rel="noopener noreferrer" class={linkClass} data-testid="{testid}-link">{s.open()}<span class="sr-only"> {s.opensNewTab()}</span></a>
      </p>
    {:else}
      <p class="mt-1">{s.pendingNoLink()}</p>
    {/if}
  {:else if confirmation.kind === 'registration'}
    <p class="font-semibold">{s.registrationHeading()}</p>
    <p class="mt-1">{s.registration()}</p>
    <p class="mt-2">
      <a href={registerUrl} target="_blank" rel="noopener noreferrer" class={linkClass} data-testid="{testid}-register">{s.register()}<span class="sr-only"> {s.opensNewTab()}</span></a>
    </p>
  {:else}
    <p class="font-semibold">{s.limitHeading()}</p>
    <p class="mt-1">{s.limit()}</p>
  {/if}
</div>
