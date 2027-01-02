/**
 * amalit-portal#3833 (amalit-server#9907): a pending removal of one of the account's own sign-ins, as its person sees it.
 *
 * The server's `mySignInRemovals` answer carries `id`, `provider`, `requestedAt`, `effectiveAt` and `state`, and no reason and no
 * administrator. This model keeps only what the notice shows (the provider and the earliest date) and what the stop needs (the
 * id), so nothing else about a request can reach the page.
 */
import { t } from '$lib/i18n/t';
import { signInRemovalStrings } from '$lib/i18n/sign-in-removal-strings';

/** What a read gives a page: the OPEN requests, a read that failed, or null when none was made (an impersonated session). */
export type SignInRemovalsView = { kind: 'ok'; open: OpenRemoval[] } | { kind: 'failed' } | null;

export interface OpenRemoval {
  id: string;
  /** The server's provider code as sent (`GOOGLE`, `APPLE`, `GITHUB`, or one this portal does not know yet). */
  provider: string;
  /** The earliest date the sign-in can be removed, as an ISO time. The server also waits for its own notice, so this is never "the date". */
  effectiveAt: string;
}

/** The outcome of a stop, as the action sends it to the page. */
export type StopOutcome =
  | { id: string; kind: 'stopped'; provider: string }
  | { id: string; kind: 'not-found' }
  | { id: string; kind: 'refused' }
  | { id: string; kind: 'failed' };

/** The providers this portal can name. An unknown code is shown as the raw code (as text, never as HTML). */
export function removalProviderName(code: string): string {
  switch (code) {
    case 'GOOGLE': return t('account.sign-ins.provider.google', 'Google');
    case 'APPLE': return t('account.sign-ins.provider.apple', 'Apple');
    case 'GITHUB': return t('account.sign-ins.provider.github', 'GitHub');
    default: return code;
  }
}

const str = (v: unknown): v is string => typeof v === 'string' && v !== '';

/**
 * The OPEN requests of a server answer. A row that is not OPEN, or is not the shape the server documents, is dropped: a notice
 * names a request that is live and readable, and a half-formed row would name a date the person cannot trust.
 */
export function openRemovals(rows: unknown): OpenRemoval[] {
  if (!Array.isArray(rows)) return [];
  const out: OpenRemoval[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (r.state !== 'OPEN' || !str(r.id) || !str(r.provider) || !str(r.effectiveAt) || Number.isNaN(new Date(r.effectiveAt).getTime())) continue;
    out.push({ id: r.id, provider: r.provider, effectiveAt: r.effectiveAt });
  }
  return out.sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt) || a.id.localeCompare(b.id));
}

/** The open request for one provider, if any (the settings page lists it beside that provider). */
export function openRemovalFor(view: SignInRemovalsView | undefined, provider: string): OpenRemoval | null {
  return view?.kind === 'ok' ? (view.open.find((r) => r.provider === provider) ?? null) : null;
}

/** The plain sentence for a stop's answer: never an error's look, and nothing the server did not say. */
export function stopOutcomeText(o: StopOutcome): string {
  switch (o.kind) {
    case 'stopped': return signInRemovalStrings.stopped(removalProviderName(o.provider));
    case 'not-found': return signInRemovalStrings.notFound();
    case 'refused': return signInRemovalStrings.refused();
    default: return signInRemovalStrings.failed();
  }
}
