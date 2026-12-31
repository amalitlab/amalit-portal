import { t } from '$lib/i18n/t';
import type { QuestionNav } from '$lib/server/questions';

/**
 * The question page's "k of N unanswered". When the log is longer than the page that was read (`more`), N is a floor, so it is
 * written "N+" and never as a number below the real one (portal#3763). The plus has its own strings, so a translation can place it.
 */
export function questionNavLabel(nav: Pick<QuestionNav, 'position' | 'total' | 'more'>): string {
  if (nav.more) {
    return nav.position != null
      ? t('question.nav.position-open-more', '{position} of {total}+ unanswered', { position: nav.position, total: nav.total })
      : t('question.nav.total-open-more', '{total}+ unanswered', { total: nav.total });
  }
  return nav.position != null
    ? t('question.nav.position-open', '{position} of {total} unanswered', { position: nav.position, total: nav.total })
    : t('question.nav.total-open', '{total} unanswered', { total: nav.total });
}

/** What the plus means, for the label's tooltip: the questions beyond the page were not read, not absent. */
export function questionNavHint(nav: Pick<QuestionNav, 'more'>): string | undefined {
  return nav.more ? t('question.nav.more-hint', 'There are more questions in this log than are listed here.') : undefined;
}
