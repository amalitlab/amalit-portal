/**
 * portal#1377 S2: fixed copy for a refused boot-prompt compile. Pure. The
 * server's prose and the thrown message are never shown: a ClientError carries
 * the request variables, and an include refusal names a target the caller may
 * not be allowed to know. Every refusal says nothing changed.
 */
import { t } from '$lib/i18n/t';

function include(code: string, position: unknown): string | null {
  if (!code.startsWith('BOOT_PROMPT_INCLUDE_')) return null;
  // The kind is the code's tail ("MISSING", "PIN_..."), in plain words; never a target.
  const kind = code.slice('BOOT_PROMPT_INCLUDE_'.length).toLowerCase().replace(/_/g, ' ');
  return typeof position === 'number'
    ? t('boot.compile.refused.include-at', 'An include in the source can’t be built ({kind}, at character {pos}).', { kind, pos: position })
    : t('boot.compile.refused.include', 'An include in the source can’t be built ({kind}).', { kind });
}

export function compileRefusalStatus(code: string | null | undefined): 403 | 404 | 409 | 422 | 500 {
  switch (code) {
    case 'BOOT_PROMPT_COMPILE_NOT_PERMITTED':
    case 'BOOT_PROMPT_GRANT_REQUIRED':
      return 403;
    case 'BOOT_PROMPT_NO_SOURCE':
      return 404;
    case 'CONFLICT':
      return 409;
    case 'BOOT_PROMPT_SOURCE_INVALID':
    case 'BOOT_PROMPT_NODE_TYPE':
    case 'BOOT_PROMPT_TARGET_RETIRED':
    case 'BOOT_PROMPT_COMPILE_LIMIT_EXCEEDED':
      return 422;
    default:
      return code?.startsWith('BOOT_PROMPT_INCLUDE_') ? 422 : 500;
  }
}

/**
 * `approvedRevision` is the latest approved revision (null: none approved;
 * undefined: couldn't be read, so the line makes no claim about it).
 */
export function compileRefusalText(code: string | null | undefined, position: unknown, approvedRevision: number | null | undefined, level: 'Agent' | 'App' | 'worker' = 'Agent'): string {
  const c = code ?? '';
  if (c === 'CONFLICT') return t('boot.compile.conflict', 'The prompt couldn’t be built right now. Try again.');
  const typed = ['BOOT_PROMPT_COMPILE_NOT_PERMITTED', 'BOOT_PROMPT_NO_SOURCE', 'BOOT_PROMPT_SOURCE_INVALID', 'BOOT_PROMPT_NODE_TYPE', 'BOOT_PROMPT_TARGET_RETIRED', 'BOOT_PROMPT_GRANT_REQUIRED', 'BOOT_PROMPT_COMPILE_LIMIT_EXCEEDED'];
  if (!typed.includes(c) && !['MALFORMED', 'UNAVAILABLE', 'RETIRED', 'REVISION_UNAVAILABLE', 'SOURCE_DISALLOWED', 'CYCLE', 'TOO_DEEP', 'LITERAL_TEMPLATE'].some(tail => c === `BOOT_PROMPT_INCLUDE_${tail}`)) return t('boot.compile.unknown-outcome', 'Couldn’t confirm whether the prompt was built. Reload the page to check before trying again.');
  let lead: string;
  switch (c) {
    case 'BOOT_PROMPT_COMPILE_NOT_PERMITTED':
      lead = t('boot.compile.refused.not-permitted', 'This prompt can’t be updated here. It takes whoever manages this {owner}, signed in as themselves, and an Agent or worker that still exists.', { owner: level === 'Agent' ? 'Agent' : 'App' }); break;
    case 'BOOT_PROMPT_NO_SOURCE':
      lead = t('boot.compile.refused.no-source', 'There is no source to build from.'); break;
    case 'BOOT_PROMPT_SOURCE_INVALID':
    case 'BOOT_PROMPT_NODE_TYPE':
      lead = t('boot.compile.refused.source-invalid', 'The source node isn’t a boot-prompt source.'); break;
    case 'BOOT_PROMPT_TARGET_RETIRED':
      lead = t('boot.compile.refused.target-retired', 'This {level} has been retired, so its prompt can’t be updated.', { level }); break;
    case 'BOOT_PROMPT_GRANT_REQUIRED':
      lead = t('boot.compile.refused.grant-required', 'An include in the source needs a grant that this {level} doesn’t have.', { level }); break;
    case 'BOOT_PROMPT_COMPILE_LIMIT_EXCEEDED':
      lead = t('boot.compile.refused.limit', 'The source includes too much to build in one go.'); break;
    case 'BOOT_PROMPT_INCLUDE_LITERAL_TEMPLATE':
      // amalit-server#9052: a literal node (record, chat message, or one a run wrote) holds template syntax the bind would render.
      lead = typeof position === 'number'
        ? t('boot.compile.refused.literal-template-at', 'The included node at character {pos} is a literal node whose text holds template syntax, so it can’t be included as is and the prompt wasn’t built. Take the braces out of the included text, or leave the include out.', { pos: position })
        : t('boot.compile.refused.literal-template', 'An included node is a literal node whose text holds template syntax, so it can’t be included as is and the prompt wasn’t built. Take the braces out of the included text, or leave the include out.');
      break;
    default:
      lead = include(c, position) ?? t('boot.compile.refused.unknown', 'The prompt couldn’t be built. Try again.');
  }
  const tail = approvedRevision === undefined
    ? t('boot.compile.unchanged-unknown', 'Nothing changed.')
    : approvedRevision === null
    ? t('boot.compile.unchanged-none', 'Nothing changed; no revision is approved yet.')
    : t('boot.compile.unchanged', 'Nothing changed; revision {m} is the latest approved revision.', { m: approvedRevision });
  return `${lead} ${tail}`;
}
