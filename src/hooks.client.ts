// STUB (portal#3753, red first): the real handler lands with the implementation commit.
import type { HandleClientError } from '@sveltejs/kit';
export const handleError: HandleClientError = ({ message }) => ({ message });
