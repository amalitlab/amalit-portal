import type { ReverseLinkAdvice } from '$lib/reverse-link-advice';

/** Reactive props for ReverseLinkWarnings, so a test can hand the same component a new answer. */
export function adviceProps(advice: ReverseLinkAdvice[], overlay: boolean) {
  const props = $state({ advice, overlay });
  return props;
}
