import { describe, expect, it } from 'vitest';
import { lifecycleLabel, lifecycleStateOf } from './lifecycle';

// amalit-portal#3041: the worker page's lifecycle control. `lifecycleOverride` is null both when the worker follows its Agent and when the
// caller may see only the worker's profile, so the withheld case is told apart by the working-state marker `leaveAlone`, which is
// null only when withheld (false means "not marked").
describe('lifecycleStateOf', () => {
  it('is null when the working state is withheld, even if no override shows', () => {
    expect(lifecycleStateOf({ leaveAlone: null, lifecycleOverride: null, agent: { lifecycle: 'LONG_LIVED' } })).toBeNull();
    expect(lifecycleStateOf({ lifecycleOverride: null, agent: { lifecycle: 'LONG_LIVED' } })).toBeNull();
  });
  it('a worker that follows its Agent has no override and shows the Agent lifecycle', () => {
    expect(lifecycleStateOf({ leaveAlone: false, lifecycleOverride: null, agent: { lifecycle: 'SHORT_LIVED' } })).toEqual({ override: null, agent: 'SHORT_LIVED' });
  });
  it('an override is the worker own, beside the Agent lifecycle', () => {
    expect(lifecycleStateOf({ leaveAlone: true, lifecycleOverride: 'SHORT_LIVED', agent: { lifecycle: 'LONG_LIVED' } })).toEqual({ override: 'SHORT_LIVED', agent: 'LONG_LIVED' });
  });
  it('an Agent that does not resolve leaves the Agent lifecycle unknown, never guessed', () => {
    expect(lifecycleStateOf({ leaveAlone: false, lifecycleOverride: null, agent: null })).toEqual({ override: null, agent: null });
  });
  it('an unknown lifecycle word is not taken for one of the two', () => {
    expect(lifecycleStateOf({ leaveAlone: false, lifecycleOverride: 'ETERNAL' as never, agent: { lifecycle: 'LONG_LIVED' } })).toEqual({ override: null, agent: 'LONG_LIVED' });
  });
});

describe('lifecycleLabel', () => {
  it('says the two lifecycles in plain words', () => {
    expect(lifecycleLabel('LONG_LIVED')).toBe('Long-lived');
    expect(lifecycleLabel('SHORT_LIVED')).toBe('Short-lived');
  });
});
