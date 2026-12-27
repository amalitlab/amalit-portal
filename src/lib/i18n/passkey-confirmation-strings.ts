/**
 * portal#3312 — copy for an act the server asks a passkey for. The wording says what has NOT happened yet (the page
 * must not read as done) and what to do next; the server page does the confirming.
 */
import { t } from './t';
import type { PasskeyAct, PasskeyUnavailableReason } from '$lib/passkey-confirmation';

/**
 * The body of the refusal for a caller that can never confirm: the reason first, then what to do, in sentences that are
 * whole in themselves (nothing spliced into another sentence, as word order differs between languages). An automated
 * run or a worker session cannot sign in as a person, so each says who has to do the act. IMPERSONATION, APP_KEY, a reason
 * the portal has no words for and no reason at all get the general body.
 */
function unavailableBody(reason: PasskeyUnavailableReason | null): string {
  switch (reason) {
    case 'RUN':
      return t('passkey-confirmation.unavailable.body.run', 'An automated run cannot confirm with a passkey, and nothing was changed. A person has to do this.');
    case 'WORKER_SESSION':
      return t('passkey-confirmation.unavailable.body.worker-session', 'A worker session cannot confirm with a passkey, and nothing was changed. Ask the person who holds it to do this.');
    default:
      return t('passkey-confirmation.unavailable.body', 'This session cannot confirm with a passkey, and nothing was changed. Sign in as yourself and try again.');
  }
}

export const passkeyConfirmationStrings = {
  pendingHeading: (): string => t('passkey-confirmation.pending.heading', 'Waiting for your passkey'),
  pending: (act: PasskeyAct): string => {
    switch (act) {
      case 'api-key':
        return t('passkey-confirmation.pending.api-key', 'Your API key has not been created yet. Confirm with your passkey to create it. The confirmation page shows the key once.');
      case 'delete-account':
        return t('passkey-confirmation.pending.delete-account', 'Your account has not been deleted. Confirm with your passkey to delete it.');
      case 'delete-other-account':
        return t('passkey-confirmation.pending.delete-other-account', 'The account has not been deleted. Confirm with your own passkey to delete it.');
      case 'owner-grant':
        return t('passkey-confirmation.pending.owner-grant', 'The Owner role has not been granted yet. Confirm with your passkey to grant it.');
      case 'owner-invite':
        return t('passkey-confirmation.pending.owner-invite', 'The invitation has not been created yet. Confirm with your passkey to create it. The confirmation page shows the invitation code once. No invite link is shown here.');
      default: {
        const unhandled: never = act;
        throw new Error(`Unknown passkey act: ${String(unhandled)}`);
      }
    }
  },
  // A request IS waiting, but its link failed the check, so none is shown. Asking again adds another waiting request.
  pendingNoLink: (): string => t('passkey-confirmation.pending.no-link', 'A confirmation is waiting, but its link could not be checked, so it is not shown here. Asking again adds another waiting confirmation.'),
  unavailableHeading: (): string => t('passkey-confirmation.unavailable.heading', 'Needs you, signed in as yourself'),
  unavailable: (reason: PasskeyUnavailableReason | null = null): string => unavailableBody(reason),
  noRequestHeading: (): string => t('passkey-confirmation.no-request.heading', 'No confirmation to open'),
  noRequest: (): string => t('passkey-confirmation.no-request.body', 'The server asked for a passkey confirmation but gave none to open here, so nothing was changed. Try once more; if it happens again, contact support.'),
  open: (): string => t('passkey-confirmation.open', 'Open the confirmation page'),
  opensNewTab: (): string => t('passkey-confirmation.opens-new-tab', '(opens on the server in a new tab)'),
  registrationHeading: (): string => t('passkey-confirmation.registration.heading', 'Register a passkey first'),
  registration: (): string => t('passkey-confirmation.registration.body', 'This needs a passkey, and you have none yet. Register one, then try again.'),
  register: (): string => t('passkey-confirmation.registration.link', 'Register a passkey'),
  coolingOffHeading: (): string => t('passkey-confirmation.cooling-off.heading', 'Your passkey is new'),
  coolingOff: (): string => t('passkey-confirmation.cooling-off.body', 'A new passkey has a short waiting period before it can confirm this. Nothing was changed.'),
  coolingOffUntil: (when: string): string => t('passkey-confirmation.cooling-off.until', 'Try again after {when}.', { when }),
  limitHeading: (): string => t('passkey-confirmation.limit.heading', 'Too many confirmations waiting'),
  limit: (): string => t('passkey-confirmation.limit.body', 'You have several confirmations waiting. Finish one, or wait for them to expire, then try again.'),
};
