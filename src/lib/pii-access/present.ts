import { t } from '$lib/i18n/t';
import { fmtRunTime } from '$lib/flow/runs';
import type { PiiRecord, RecordActor, RecordKind } from './types';

export function kindLabel(kind: RecordKind): string {
  switch (kind) {
    case 'ACCESS': return t('app.pii.record.kind.access', 'Access');
    case 'GAP': return t('app.pii.record.kind.gap', 'Gap');
    case 'LIST_CHANGE': return t('app.pii.record.kind.list', 'List changed');
    case 'REVIEWERS_CHANGE': return t('app.pii.record.kind.reviewers', 'Reviewers changed');
    default: return String(kind); // a kind a newer server adds is named, never a blank cell
  }
}

/**
 * Who did it. Only `erased` says the account is gone (a null name alone does not: the person may have no name, or
 * the caller may not see it), so a null name on a live account reads as no name shown. The id always follows.
 */
export function actorLabel(a: RecordActor): string {
  const who = a.erased
    ? t('app.pii.record.actor.gone', 'Removed account')
    : a.name || t('app.pii.record.actor.no-name', 'No name shown');
  const kind = a.kind === 'WORKER' ? t('app.pii.record.actor.worker', 'Worker') : t('app.pii.record.actor.person', 'Person');
  return `${kind}: ${who} (${a.id})`;
}

/** One plain sentence per row kind. */
export function summary(r: PiiRecord, names: Record<string, string | null> = {}): string {
  switch (r.kind) {
    case 'ACCESS': {
      const what = r.path ?? t('app.pii.record.no-path', 'no path');
      return t('app.pii.record.access', '{tool} on {path}', { tool: r.toolName ?? '', path: what }) + (r.harness ? ` (${r.harness})` : '');
    }
    case 'GAP': {
      const times = { from: fmtRunTime(r.gapFirstAt), to: fmtRunTime(r.gapLastAt) };
      return r.missedCount === 1
        ? t('app.pii.record.gap-one', '1 access was missed between {from} and {to}.', times)
        : t('app.pii.record.gap', '{n} accesses were missed between {from} and {to}.', { n: String(r.missedCount ?? 0), ...times });
    }
    case 'LIST_CHANGE': {
      const n = r.entries?.length ?? 0;
      return n === 1 ? t('app.pii.record.list-change-one', 'List replaced, 1 entry') : t('app.pii.record.list-change', 'List replaced, {n} entries', { n: String(n) });
    }
    case 'REVIEWERS_CHANGE': {
      const ids = r.reviewerUserIds ?? [];
      return ids.length === 0
        ? t('app.pii.record.reviewers-none', 'Reviewers replaced: nobody is named.')
        : t('app.pii.record.reviewers-change', 'Reviewers replaced: {names}', { names: ids.map((id) => names[id] ?? id).join(', ') });
    }
    default:
      return t('app.pii.record.unknown', 'An entry of a kind this screen does not know: {kind}', { kind: String((r as { kind: string }).kind) });
  }
}
