import { t } from '$lib/i18n/t';
import type { QuestionNav } from '$lib/server/questions';

/**
 * The question page's "k of N unanswered". When the log is longer than the page that was read (`more`), N is a floor, so it is
 * written "N+" and never as a number below the real one (portal#3763).
 */
export function questionNavLabel(nav: Pick<QuestionNav, 'position' | 'total' | 'more'>): string {
  const total = nav.more ? `${nav.total}+` : nav.total;
  return nav.position != null
    ? t('question.nav.position-open', '{position} of {total} unanswered', { position: nav.position, total })
    : t('question.nav.total-open', '{total} unanswered', { total });
}

export const questionNavHint = (_nav: Pick<QuestionNav, 'more'>): string | undefined => undefined; // STUB (red first)
