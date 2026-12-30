// STUB (portal#3755, red first): the real module lands with the implementation commit.
import type { Handle } from '@sveltejs/kit';
export function noteSuspended(_response: unknown): void {}
export const suspendedRequestHandle: Handle = async ({ event, resolve }) => resolve(event);
