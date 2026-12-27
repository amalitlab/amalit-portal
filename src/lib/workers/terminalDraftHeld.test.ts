/**
 * portal#3292 — a delivery held for a draft (`draft_held`, hadron-server#6402; hadron-cli#3782, QGO B: show it, alarm nobody).
 * The label shipped with the snapshot refresh (portal#3533); this pins what the issue asks of it on the pages that show a
 * worker's terminal report: the roster cell (compact) and the worker page (full) read it in words, it is shown exactly where
 * `no_screen` is, and it adds no alarm. An unknown reason still reads "Other reason".
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TerminalStatus from '$lib/components/TerminalStatus.svelte';
import { terminalBadge, terminalReasonLabel, terminalSummary } from './terminal';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const fresh = new Date(NOW - 60_000).toISOString();
const report = (reason: string, status = 'locked', checkedAt = fresh) => ({ status, reason, checkedAt, lastTurnAt: fresh });
const badgeOf = (reason: string, status?: string, checkedAt?: string) => terminalBadge(report(reason, status, checkedAt), true, NOW)!;

describe('draft_held on the roster and the worker page', () => {
  it('reads in words that say a message is held because a draft is typed, never the code', () => {
    const label = terminalReasonLabel('draft_held');
    expect(label).not.toBe('Other reason');
    expect(label).not.toContain('_');
    // The words are pinned, not a pattern: Uma (UX) chose them to lead with the cause and to fit the roster pill whole.
    expect(label).toBe('Draft typed, message held');
  });

  it('a locked report with the reason is summarised as "Locked: <label>", the text the roster column shows, searches and sorts by', () => {
    const b = badgeOf('draft_held');
    expect(b.state).toBe('locked');
    expect(terminalSummary(b)).toBe(`Locked: ${terminalReasonLabel('draft_held')}`);
  });

  it('is shown exactly as no_screen is: the same state, label, dates and tone, only the reason words differ', () => {
    const { reason: heldReason, ...held } = badgeOf('draft_held');
    const { reason: otherReason, ...noScreen } = badgeOf('no_screen');
    expect(held).toEqual(noScreen);
    expect(held.state).toBe('locked');
    expect(heldReason).not.toBe(otherReason);
    const tone = (reason: string) => render(TerminalStatus, { props: { badge: badgeOf(reason), now: NOW, compact: true } }).body.match(/class="[^"]*rounded-full[^"]*"/)?.[0];
    expect(tone('no_screen')).toContain('bg-amber-100');
    expect(tone('draft_held')).toBe(tone('no_screen'));
  });

  it('adds no alarm: it is not "dark", not a red tone, and says nothing of overdue', () => {
    const b = badgeOf('draft_held');
    expect(b.state).not.toBe('dark');
    for (const compact of [true, false]) {
      const html = render(TerminalStatus, { props: { badge: b, now: NOW, compact } }).body;
      expect(html).not.toMatch(/bg-red-|text-red-/);
      expect(html).not.toMatch(/overdue|alarm|stuck/i);
      expect(html).toContain(terminalReasonLabel('draft_held'));
    }
  });

  it('the roster cell and the worker page both carry the reason in words', () => {
    const b = badgeOf('draft_held');
    const compact = render(TerminalStatus, { props: { badge: b, now: NOW, compact: true } }).body;
    const full = render(TerminalStatus, { props: { badge: b, now: NOW } }).body;
    expect(compact).toContain(`Locked: ${terminalReasonLabel('draft_held')}`);
    expect(full).toContain('Locked');
    expect(full).toContain(terminalReasonLabel('draft_held'));
  });

  it('an old report withholds the reason, as for every reason: it reads Stale', () => {
    const old = new Date(NOW - 3 * 3600_000).toISOString();
    const b = badgeOf('draft_held', 'locked', old);
    expect(b.state).toBe('stale');
    expect(b.reason).toBeNull();
  });

  it('a reason the portal does not know still reads "Other reason", and never the code', () => {
    const b = badgeOf('draft_held_v2');
    expect(b.reason).toBe('Other reason');
    expect(render(TerminalStatus, { props: { badge: b, now: NOW, compact: true } }).body).not.toContain('draft_held_v2');
  });
});
