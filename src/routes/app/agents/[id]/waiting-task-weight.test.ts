/**
 * portal#3301 (hadron-server#6500): `Agent.waitingTaskWeight` is a number from 0.1 to 1 with at most two decimals. It is
 * judged in hundredths, never with float arithmetic, so 0.29 and 0.07 are decided exactly.
 */
import { describe, expect, it } from 'vitest';
import { parseWaitingTaskWeight } from './waiting-task-weight';

describe('parseWaitingTaskWeight (portal#3301)', () => {
  it.each([['1', 100], ['1.0', 100], ['1.00', 100], [' 0.5 ', 50], ['0.1', 10], ['0.10', 10], ['0.29', 29], ['0.07x', null], ['0.99', 99], ['0.25', 25]])(
    '%j',
    (raw, hundredths) => {
      const r = parseWaitingTaskWeight(raw);
      if (hundredths === null) expect(r.ok).toBe(false);
      else expect(r).toEqual({ ok: true, value: (hundredths as number) / 100, hundredths });
    },
  );

  it.each([undefined, null, 5, '', '  ', '0', '0.0', '0.05', '0.09', '0.07', '1.01', '1.5', '2', '-0.5', '.5', '0.123', '1e0', '5e-1', 'abc', '０.５', '0,5', '0.5.1'])(
    'refuses %j with the reason',
    (raw) => {
      const r = parseWaitingTaskWeight(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe('Enter a number from 0.1 to 1 with at most two decimals.');
    },
  );
});
