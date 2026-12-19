/**
 * #3342 — a memory share's end time.
 *
 * The server stores an INSTANT (`MemoryShare.endsAt`, a `DateTime`). The owner types a wall-clock
 * value in their own zone through `<input type="datetime-local">`, which carries no zone. These
 * helpers are the one place the two meet: the browser turns what was typed into an instant with an
 * explicit offset before it is submitted, and the server action refuses a value without one rather
 * than reading it in the server's zone.
 */

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const pad = (n: number) => String(n).padStart(2, '0');

/** The IANA zone a `datetime-local` value is read in: the browser's own. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** A `datetime-local` value to a UTC instant (`…Z`), or null when it is not a complete, real date and time. */
export function localInputToIso(value: string): string | null {
  const m = LOCAL_INPUT.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(y, mo - 1, d, h, mi);
  // `new Date` rolls an impossible date over (31 Feb becomes 3 Mar): reading that back as a different day is the failure.
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || date.getHours() !== h || date.getMinutes() !== mi) return null;
  return date.toISOString();
}

/** An instant to the `datetime-local` value that shows it in the browser's zone; empty when there is none. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * An instant as date, time and the zone it is shown in, so it is not read in another one. Empty when there is none.
 * `locale` is the BCP 47 tag the page's copy is written in, so the date follows the text around it (#3459).
 */
export function formatShareEnd(iso: string | null | undefined, locale: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  };
  try {
    return d.toLocaleString(locale, options);
  } catch (e) {
    // The tag comes from a translated string, and an invalid one throws: that must not take the whole tab down.
    if (!(e instanceof RangeError)) throw e;
    return d.toLocaleString('en-US', options);
  }
}
