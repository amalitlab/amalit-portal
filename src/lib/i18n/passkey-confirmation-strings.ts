/**
 * portal#3312 — copy for an act the server asks a passkey for. The wording says what has NOT happened yet (the page
 * must not read as done) and what to do next; the server page does the confirming.
 */
import { t } from './t';
import type { PasskeyAct } from '$lib/passkey-confirmation';

export const passkeyConfirmationStrings = {
  pendingHeading: (): string => t('passkey-confirmation.pending.heading', 'Waiting for your passkey'),
  pending: (act: PasskeyAct): string => {
    switch (act) {
      case 'api-key':
        return t('passkey-confirmation.pending.api-key', 'Your API key has not been created yet. Confirm with your passkey to create it. The confirmation page shows the key once.');
      case 'delete-account':
        return t('passkey-confirmation.pending.delete-account', 'Your account has not been deleted. Confirm with your passkey to delete it.');
      case 'owner-grant':
        return t('passkey-confirmation.pending.owner-grant', 'The Owner role has not been granted yet. Confirm with your passkey to grant it.');
      case 'owner-invite':
        return t('passkey-confirmation.pending.owner-invite', 'The invitation has not been created yet. Confirm with your passkey to create it. The confirmation page shows the invitation code once; this page has no invite link.');
    }
  },
  pendingNoLink: (): string => t('passkey-confirmation.pending.no-link', 'This session cannot be confirmed with a passkey. Sign in as yourself and try again.'),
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
