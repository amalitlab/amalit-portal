/**
 * portal#3430 — the label after "Asked …, due …" for a task's session-end
 * request. hadron-server#7057 added WITHDRAWN (the worker was given a task
 * while the request was open); the page showed nothing for it.
 */
import { describe, expect, it } from 'vitest';
import { sessionEndResolutionLabel } from './session-end';

describe('sessionEndResolutionLabel', () => {
  it.each([
    ['ENDED', 'Ended'],
    ['END_ISSUED', 'End issued to host'],
    ['NO_LIVE_HOST', 'No live host'],
    ['WITHDRAWN', 'Withdrawn'],
  ])('%s reads %s', (resolution, label) => {
    expect(sessionEndResolutionLabel(resolution)).toBe(label);
  });

  it('shows no label while the request is unresolved', () => {
    expect(sessionEndResolutionLabel(null)).toBeNull();
  });

  it('never borrows a known label for a value it does not know', () => {
    expect(sessionEndResolutionLabel('SOMETHING_NEW')).toBeNull();
  });
});
