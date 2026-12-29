/**
 * i18n strings for memory encryption (hadron-portal#3736).
 *
 * `outcomeUnknown` is shown from both sides of the wire, because the ambiguity can arise on either network hop
 * (browser to portal, portal to GraphQL). It says "we cannot tell you" rather than "it failed": on a one-way
 * operation a person told "it failed" may discard the key to a memory that is encrypted with it. A reload taken
 * immediately can also read plaintext while the request is still running, so it never asserts the negative.
 */

import { t } from './t';

export const encryptMemoryStrings = {
  /**
   * The outcome is genuinely unknown: the request was sent, the answer was
   * lost. Names the one action that resolves it.
   */
  outcomeUnknown: (): string =>
    t(
      'memory.encrypt.outcome-unknown',
      'The connection failed before we heard back, so we cannot tell you whether the encryption completed. Keep the key you entered. Reload this page: if it says this memory is encrypted, it worked and that key is the key. If it still says plaintext, the request may simply not have finished yet, so re-check in a minute, and do not discard the key until you have a definite answer. If you encrypt again, use the same key.',
    ),

  /** The server converted what it could and stopped: some of this memory may already be encrypted. */
  incomplete: (): string =>
    t(
      'memory.encrypt.incomplete',
      'Part of this memory may already be encrypted with the key you entered. Keep the key and do not use a different one. Reload this page to see where it stands, and do not discard the key until this page says the memory is encrypted.',
    ),

  /** The server said it is done. The two facts a person must carry away. */
  done: (): string =>
    t(
      'memory.encrypt.done',
      'This memory is now encrypted. We cannot recover your key, and the portal cannot open this memory’s content, so keep the key safe.',
    ),
};
