// #3770: the saved view that is applied, told to the shared TableFrame without every list wiring it. TableFrame
// provides the channel, ViewTabs (inside the frame's controls) publishes its controller's active view to it, so the
// closed toggle names the view once, for every list that uses the frame. A list with no ViewTabs never publishes, and a
// ViewTabs outside a frame finds no channel and does nothing.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('table-active-view-name');

export type ActiveViewName = { name: string | null };

/** Called by TableFrame while it initialises. */
export function provideActiveViewName(): ActiveViewName {
  const channel = $state<ActiveViewName>({ name: null });
  setContext(KEY, channel);
  return channel;
}

/** Called by ViewTabs while it initialises: the frame's channel, or null when there is no frame around it. */
export function activeViewNameChannel(): ActiveViewName | null {
  return getContext<ActiveViewName | undefined>(KEY) ?? null;
}
