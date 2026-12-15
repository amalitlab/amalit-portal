/**
 * portal#3307: a root name someone already holds. hadron-server#2822 answers it
 * with a coded `CONFLICT` on the organization and handle writes; users and
 * organizations share one name pool.
 *
 * IDs are stable under the namespace `name-taken.*`.
 */

import { t } from './t';

export const nameTakenStrings = {
  /** Creating an organization, or changing its URN. */
  orgUrn: (name: string): string =>
    t('name-taken.org-urn', 'The name “{name}” is already taken. Choose a different URN.', { name }),

  /** Changing the account handle. */
  handle: (name: string): string =>
    t('name-taken.handle', 'The name “{name}” is already taken. Choose a different handle.', { name }),
};
