/**
 * portal#3415 — the viewer's deleted Apps that still have a personal-data access record
 * (`deletedAppsWithPiiAccessRecord`). The server decides who reads which: an ADMIN or OWNER of the owning
 * organization at the time of the read, or the person who owned the App. The portal adds no rule of its own.
 *
 * The server answers an impersonated session with APP_NOT_FOUND, so we do not ask and say the view is unavailable.
 * A refused or failed read is a 503, never an empty list.
 */
import { error } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { loadDeletedApps } from '$lib/server/pii-access';
import { t } from '$lib/i18n/t';
import type { DeletedAppsPage } from '$lib/pii-access/types';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.token || locals.impersonation) return { unavailable: true, first: null as DeletedAppsPage | null };
  const read = await loadDeletedApps(gqlClient(locals.token), null);
  if (read.kind !== 'ok') throw error(503, t('app.account.deleted-apps.failed', 'Your deleted Apps could not be loaded. Try again in a moment.'));
  return { unavailable: false, first: read.value as DeletedAppsPage | null };
};
