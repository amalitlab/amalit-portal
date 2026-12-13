/** portal#3172 — the sidebar footer names the person by handle, and says nothing when the server served none. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import AccountHandleLine from './AccountHandleLine.svelte';

const html = (handle: string | null | undefined) => render(AccountHandleLine, { props: { handle } }).body;

describe('AccountHandleLine', () => {
  it('shows @handle for a person with a handle', () => {
    expect(html('ada')).toContain('@ada');
  });
  it.each([[null], [undefined], [''], ['   ']])('renders no line, and no bare @, for %j', (handle) => {
    const out = html(handle);
    expect(out).not.toContain('@');
    expect(out).not.toContain('<span');
  });
});
