// STUB (portal#3763, red first): the real label lands with the implementation commit.
import { t } from '$lib/i18n/t';
import type { QuestionNav } from '$lib/server/questions';

export function questionNavLabel(nav: Pick<QuestionNav, 'position' | 'total' | 'more'>): string {
  return nav.position != null
    ? t('question.nav.position-open', '{position} of {total} unanswered', { position: nav.position, total: nav.total })
    : t('question.nav.total-open', '{total} unanswered', { total: nav.total });
}
