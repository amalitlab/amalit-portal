import type { ActionResult } from '@sveltejs/kit';

/**
 * What the start-condition form's `onResult` needs from a result: whether it
 * carries a superforms form (so `onUpdated` will be called and ends the post),
 * and the intent that form posted. One typed read, in place of casts at the
 * call site (portal#3498).
 */
export type StartResultForm = {
  /** A success or failure that carries a superforms form. */
  answered: boolean;
  /** The posted `intent`, when the result carries a form that has one. */
  intent: string | undefined;
};

type FormCarrier = { form?: { data?: { intent?: unknown } } | null };

export function readStartResultForm(result: ActionResult): StartResultForm {
  // Only success and failure carry `data`; an error or a redirect never does.
  const data: FormCarrier | undefined =
    result.type === 'success' || result.type === 'failure' ? (result.data as FormCarrier | undefined) : undefined;
  const form = data?.form;
  const intent = form?.data?.intent;
  return { answered: form != null, intent: typeof intent === 'string' ? intent : undefined };
}
