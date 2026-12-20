import { t } from '$lib/i18n/t';

/**
 * The word after "Asked …, due …" for a task's session-end request (portal#3430).
 * Null for an unresolved request and for any value this build does not know, so
 * an unknown resolution never borrows a known one's word.
 */
export function sessionEndResolutionLabel(resolution: string | null): string | null {
  switch (resolution) {
    case 'ENDED':
      return t('app.tasks.session-end.ended', 'Ended');
    case 'END_ISSUED':
      return t('app.tasks.session-end.issued', 'End issued to host');
    case 'NO_LIVE_HOST':
      return t('app.tasks.session-end.no-host', 'No live host');
    case 'WITHDRAWN':
      return t('app.tasks.session-end.withdrawn', 'Withdrawn');
    default:
      return null;
  }
}
