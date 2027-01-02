/**
 * amalit-portal#3833: the strings of the notice of a pending sign-in removal and of its stop. IDs are stable under
 * `account.sign-in-removal.*`. The notice never reads as an error: it says what is due, that nothing changes before the date, and
 * how to keep the sign-in. It names no reason (the server sends none).
 */
import { t } from './t';

export const signInRemovalStrings = {
  region: (): string => t('account.sign-in-removal.region', 'Sign-in removal'),
  /** The sentence, per request: the provider, and the earliest date (the server also waits for its own notice, so "not before"). */
  notice: (provider: string, date: string): string =>
    t(
      'account.sign-in-removal.notice',
      'Support asked to remove your {provider} sign-in. It keeps working until then. It is removed not before {date}, and only if you do nothing.',
      { provider, date },
    ),
  how: (): string => t('account.sign-in-removal.how', 'To keep it, stop the removal.'),
  stop: (): string => t('account.sign-in-removal.stop', 'Stop removal'),
  stopping: (): string => t('account.sign-in-removal.stopping', 'Stopping…'),
  stopLabel: (provider: string): string => t('account.sign-in-removal.stop-label', 'Stop the removal of your {provider} sign-in', { provider }),
  stopped: (provider: string): string => t('account.sign-in-removal.stopped', 'The removal is stopped. Your {provider} sign-in stays.', { provider }),
  notFound: (): string => t('account.sign-in-removal.not-found', 'This request no longer exists.'),
  refused: (): string => t('account.sign-in-removal.refused', 'You cannot stop this removal from here.'),
  failed: (): string => t('account.sign-in-removal.failed', 'The removal could not be stopped. Try again.'),
  /** On the settings page, beside the provider it concerns. */
  pendingBadge: (date: string): string => t('account.sign-in-removal.pending-badge', 'Removal requested, not before {date}', { date }),
  /** On the settings page when the read failed: plain, never an empty list. */
  loadFailed: (): string => t('account.sign-in-removal.load-failed', 'Could not load pending sign-in removals.'),
};
