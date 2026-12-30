/**
 * portal#3746: the page a suspended person sees instead of the app. Every string goes through `t(id, fallback)`.
 * IDs are stable under `account.suspended.*`.
 *
 * The copy says nothing about who suspended the account or why: the portal is not told (acceptance 5).
 */
import { t } from './t';

export const suspendedAccountStrings = {
  /** The `<title>`. */
  pageTitle: (): string => t('account.suspended.page-title', 'Account suspended'),

  /** The one heading. It is also the message of the error the layouts raise. */
  heading: (): string => t('account.suspended.heading', 'Your account is suspended'),

  /** What the person most needs to hear: nothing is lost. */
  nothingDeleted: (): string =>
    t('account.suspended.nothing-deleted', 'Your account is suspended on this server. Nothing has been deleted.'),

  /** What happens next, without a promise about when. */
  comesBack: (): string =>
    t('account.suspended.comes-back', 'Everything comes back when the suspension is lifted. Reload this page then.'),

  /** The way to ask a person. */
  askSupport: (): string => t('account.suspended.ask-support', 'If you have questions, contact support.'),

  signOut: (): string => t('account.suspended.sign-out', 'Sign out'),

  contactSupport: (): string => t('account.suspended.contact-support', 'Contact support'),
};
