/**
 * #3342 — the end time of a memory share is an INSTANT the server stores, but the owner types it as
 * a wall-clock value in their own zone. These helpers are the only place the two meet, so each is
 * pinned against the failure that matters: a value that silently means a different moment.
 */
import { describe, expect, it } from 'vitest';
import { browserTimeZone, formatShareEnd, isoToLocalInput, localInputToIso } from './share-end-time';

describe('localInputToIso', () => {
  it('reads a datetime-local value as the browser’s own wall clock, and answers an instant with an offset', () => {
    const iso = localInputToIso('2030-06-15T09:30');
    expect(iso).toBe(new Date(2030, 5, 15, 9, 30).toISOString());
    // Always a UTC instant the server can parse without guessing a zone.
    expect(iso).toMatch(/Z$/);
  });

  it.each(['', '   ', 'tomorrow', '2030-13-45T99:99', '2030-06-15'])('refuses %j rather than guessing', (v) => {
    expect(localInputToIso(v)).toBeNull();
  });
});

describe('isoToLocalInput', () => {
  it('round-trips an instant through the input value', () => {
    const iso = new Date(2030, 5, 15, 9, 30).toISOString();
    expect(isoToLocalInput(iso)).toBe('2030-06-15T09:30');
    expect(localInputToIso(isoToLocalInput(iso))).toBe(iso);
  });

  it('answers an empty value for null or garbage, never "Invalid Date"', () => {
    expect(isoToLocalInput(null)).toBe('');
    expect(isoToLocalInput('nope')).toBe('');
  });
});

describe('formatShareEnd', () => {
  it('names the zone, so the time is not read in another one', () => {
    const text = formatShareEnd(new Date(2030, 5, 15, 9, 30).toISOString(), 'en-US');
    expect(text).toContain('2030');
    expect(text).toMatch(/[A-Z]{2,5}|GMT[+-]\d/);
  });

  it('is written in the locale it is given, not a fixed one (#3459)', () => {
    const iso = new Date(2030, 5, 15, 9, 30).toISOString();
    expect(formatShareEnd(iso, 'de-DE')).toContain('Juni');
    expect(formatShareEnd(iso, 'en-US')).toContain('Jun');
    expect(formatShareEnd(iso, 'en-US')).not.toContain('Juni');
  });

  it('falls back to en-US on a tag it cannot read, so a bad translation cannot take the tab down (#3459)', () => {
    const iso = new Date(2030, 5, 15, 9, 30).toISOString();
    expect(formatShareEnd(iso, 'not a locale!')).toBe(formatShareEnd(iso, 'en-US'));
    expect(formatShareEnd(iso, '')).toBe(formatShareEnd(iso, 'en-US'));
  });

  it('is empty for no end time or an unreadable one', () => {
    expect(formatShareEnd(null, 'en-US')).toBe('');
    expect(formatShareEnd('nope', 'en-US')).toBe('');
  });
});

describe('browserTimeZone', () => {
  it('answers the IANA zone the input is read in', () => {
    expect(browserTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});
