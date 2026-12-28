/**
 * portal#3646 — i18n strings for a platform admin deleting ANOTHER user's account from /app/user/[id]
 * (hrn:node:hadronmemory.com:specs:cor:aut:020:03). Namespace `user.admin-delete.*`.
 *
 * Says nothing about the person's own Apps (open in the spec), and never that the person will see the reason: it is
 * audited, not sent in the owner's notice.
 */
import { t } from './t';

/** Bounds of the reason the server accepts, after trimming, in Unicode code points (amalit-server#8539). */
export const ADMIN_DELETE_REASON_MAX = 500;

export const adminDeleteStrings = {
  heading: (): string => t('user.admin-delete.heading', 'Delete this account'),
  consequences: (): string =>
    t(
      'user.admin-delete.consequences',
      'Deleting an account is permanent and cannot be undone. The person is removed from their organizations, and ' +
        'organizations where they are the only member are retired.',
    ),
  recorded: (): string =>
    t('user.admin-delete.recorded', 'The deletion is recorded with your reason and your name. The reason is kept for the audit.'),
  button: (): string => t('user.admin-delete.button', 'Delete account…'),
  reasonLabel: (): string => t('user.admin-delete.reason-label', 'Reason'),
  reasonHelp: (max: number): string => t('user.admin-delete.reason-help', 'Required, up to {max} characters.', { max }),
  confirmLabel: (handle: string): string => t('user.admin-delete.confirm-label', 'Type {handle} to confirm', { handle }),
  submit: (): string => t('user.admin-delete.submit', 'Permanently delete this account'),
  submitting: (): string => t('user.admin-delete.submitting', 'Deleting…'),
  cancel: (): string => t('user.admin-delete.cancel', 'Cancel'),
  reauthLine: (): string =>
    t(
      'user.admin-delete.reauth-line',
      'You signed in again, as deleting an account needs a recent sign-in. Nothing has been deleted yet: enter the reason ' +
        'and the handle again.',
    ),
  /** Shown on the sign-in page when this action asked for a fresh sign-in (portal#3690). Same rule as deleting your own account: only the sentence differs. */
  signInReason: (): string =>
    t(
      'user.admin-delete.sign-in-reason',
      'Deleting another person’s account needs a sign-in from the last few minutes. Sign in again and you will come back ' +
        'to the confirmation. Nothing has been deleted.',
    ),
  /** The page a plain (no-JavaScript) form lands on after the account is deleted. It names no one. */
  doneHeading: (): string => t('user.admin-delete.done-heading', 'The account is deleted'),
  doneBody: (): string => t('user.admin-delete.done-body', 'The deletion is recorded with your reason. Nothing more is shown about the account.'),
  doneLink: (): string => t('user.admin-delete.done-link', 'Back to the dashboard'),
  errorReasonRequired: (): string => t('user.admin-delete.error-reason-required', 'Give a reason.'),
  errorReasonTooLong: (max: number): string => t('user.admin-delete.error-reason-too-long', 'The reason is at most {max} characters.', { max }),
  errorConfirmMismatch: (handle: string): string => t('user.admin-delete.error-confirm-mismatch', 'Type {handle} to confirm.', { handle }),
  errorSoleOrgOwner: (): string =>
    t(
      'user.admin-delete.error-sole-org-owner',
      'This person is the sole owner of organizations that still have other members, so nothing was deleted. ' +
        'Ownership of each one has to be transferred (or the organization deleted) first:',
    ),
  /** The refusal when the server named no organizations we can list: the same words, with no colon promising a list. */
  errorSoleOrgOwnerNoList: (): string =>
    t(
      'user.admin-delete.error-sole-org-owner-no-list',
      'This person is the sole owner of organizations that still have other members, so nothing was deleted. ' +
        'Ownership of each one has to be transferred (or the organization deleted) first.',
    ),
  errorChanged: (): string =>
    t('user.admin-delete.error-changed', 'This page is out of date: the account under this reference has changed. Nothing was deleted. Reload the page and check who you are deleting.'),
  errorOwnAccount: (): string =>
    t('user.admin-delete.error-own-account', 'Your own account is deleted from your account page (/app/account), not from here. Nothing was deleted.'),
  errorGeneric: (): string => t('user.admin-delete.error-generic', 'Failed to delete the account'),
  deleted: (): string => t('user.admin-delete.deleted', 'The account is deleted.'),
};
