import { t } from '$lib/i18n/t';

/**
 * portal#3301 (hadron-server#6500): `Agent.waitingTaskWeight` is a number from 0.1 to 1 with at most two decimals. It is
 * judged in hundredths from the digits typed, never by float arithmetic, so 0.29 and 0.07 are decided exactly. The control
 * and the action share this, so a refusal reads the same before and after the server; the server's own check stays the
 * authority (BAD_USER_INPUT).
 */
export const WAITING_TASK_WEIGHT_MIN_HUNDREDTHS = 10;
export const WAITING_TASK_WEIGHT_MAX_HUNDREDTHS = 100;

export type WaitingTaskWeightParse = { ok: true; value: number; hundredths: number } | { ok: false; reason: string };

export function parseWaitingTaskWeight(raw: unknown): WaitingTaskWeightParse {
  const text = typeof raw === 'string' ? raw.trim() : '';
  // ASCII digits only: no sign, exponent, separator, bare ".5" or full-width digit.
  const m = /^([0-9]{1,3})(?:\.([0-9]{1,2}))?$/.exec(text);
  if (m) {
    const hundredths = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
    if (hundredths >= WAITING_TASK_WEIGHT_MIN_HUNDREDTHS && hundredths <= WAITING_TASK_WEIGHT_MAX_HUNDREDTHS) {
      return { ok: true, value: hundredths / 100, hundredths };
    }
  }
  return { ok: false, reason: t('agent.waiting-task-weight.error.invalid', 'Enter a number from 0.1 to 1 with at most two decimals.') };
}
