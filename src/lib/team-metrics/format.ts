import { t } from '$lib/i18n/t';

/**
 * amalit-portal#3321: the server's `ageSeconds` in words. It is the server's figure as of `asOf`; this only picks a
 * unit and never reads a clock or `createdAt`. The largest whole unit is shown ("3 days"), and under a minute is "Under a minute".
 */
export function formatAge(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  if (days >= 1) return days === 1 ? t('team-metrics.age.day', '1 day') : t('team-metrics.age.days', '{n} days', { n: days });
  const hours = Math.floor(s / 3600);
  if (hours >= 1) return hours === 1 ? t('team-metrics.age.hour', '1 hour') : t('team-metrics.age.hours', '{n} hours', { n: hours });
  const minutes = Math.floor(s / 60);
  if (minutes >= 1) return minutes === 1 ? t('team-metrics.age.minute', '1 minute') : t('team-metrics.age.minutes', '{n} minutes', { n: minutes });
  return t('team-metrics.age.under-minute', 'Under a minute');
}

/** UTC and a fixed locale on purpose: the server renders this and the browser re-renders it, and a local zone would differ between them. */
export const formatUtc = (iso: string): string =>
  `${new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
