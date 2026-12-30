/**
 * portal#3743 — the refusal a visitor sees on a public form when one address has used it too often.
 * The minute count follows CLDR plural categories like activity-strings.ts: `-one` and `-other` carry the English
 * defaults, and an untranslated category falls back to English for n.
 */
import { t } from './t';

const COPY_LOCALE = 'en';

export function waitIn(locale: string, minutes: number): string {
  const category = new Intl.PluralRules(locale).select(minutes);
  const english =
    new Intl.PluralRules(COPY_LOCALE).select(minutes) === 'one'
      ? 'Too many tries from your connection. Please try again in {minutes} minute.'
      : 'Too many tries from your connection. Please try again in {minutes} minutes.';
  return t(`form.rate-limited.wait-${category}`, english, { minutes: String(minutes) });
}

export const rateLimitedStrings = {
  wait: (minutes: number): string => waitIn(COPY_LOCALE, minutes),
};
