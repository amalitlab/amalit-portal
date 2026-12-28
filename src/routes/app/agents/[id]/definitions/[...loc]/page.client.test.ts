import { afterEach, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });
it('renders inherited Markdown with the node sanitizer and updates reused views', async () => {
  const props = reactiveProps({ data: {
    agent: { id: 'child', name: 'Child', urn: 'hrn:agent:example.com:child', systemMemoryId: 'child-memory' },
    node: { id: 'node', name: 'Ship', loc: 'tasks:ship', urn: 'hrn:node:example.com:base:tasks:ship', content: '## Steps\n\n1. **Review**\n\n| Severity | Meaning |\n| --- | --- |\n| P1 | Broken |\n\n<script>danger()</script><style>body { display:none }</style><div class="fixed inset-0" style="position:fixed;color:red">Safe formatting</div><form method="POST" action="?/delete"><button>Submit</button></form>', inheritedFrom: { agentId: 'base', agentUrn: 'hrn:agent:example.com:base' } },
    register: { kind: 'unavailable' },
  } });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
  const root = mounted.target;
  expect(root.querySelector('h2')?.textContent).toBe('Steps');
  expect(root.querySelector('ol strong')?.textContent).toBe('Review');
  expect(root.querySelector('td')?.textContent).toBe('P1');
  expect(root.querySelector('script, style, form')).toBeNull();
  const content = root.querySelector('.prose')!;
  expect(content.querySelector('.fixed')).toBeNull();
  expect(content.querySelector('[style]')?.getAttribute('style')).not.toContain('position');
  expect(content.querySelector('button')).toBeNull();
  props.data = { ...props.data, node: { ...props.data.node, content: '## Changed\n\nNew **body**' } };
  flushSync(); await tick();
  expect(root.querySelector('h2')?.textContent).toBe('Changed');
  expect(root.textContent).not.toContain('Steps');
});

// portal#3727: an agent's effective definition can be inherited, so its text may come from another memory than the agent's own, and this
// page reads no memory's switch for it. Where text cannot be told apart every image in it is the text written: no <img>, no request.
it('shows an image in a definition as the text written, with no request (#3727)', async () => {
  const REMOTE = 'https://tracker.example/beacon.png?who=reader';
  const RAW = 'https://tracker.example/raw.gif';
  const props = reactiveProps({ data: {
    agent: { id: 'child', name: 'Child', urn: 'hrn:agent:example.com:child', systemMemoryId: 'child-memory' },
    node: { id: 'node', name: 'Ship', loc: 'tasks:ship', urn: 'hrn:node:example.com:base:tasks:ship', content: `Steps ![remote](${REMOTE}) and <img src="${RAW}" alt="raw"> done`, inheritedFrom: null },
    register: { kind: 'unavailable' },
  } });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
  const content = mounted.target.querySelector('.prose')!;
  expect([...mounted.target.querySelectorAll('img, [src], [srcset]')].filter((e) => e.outerHTML.includes('tracker.example'))).toEqual([]);
  expect(content.textContent).toContain(`![remote](${REMOTE})`);
  expect(content.textContent).toContain(`<img src="${RAW}"`);
  expect(content.textContent).toContain('Steps');
});
