// #3823: mounts the real ConversationCanvas for scripts/test-conversation-connect.mjs. Three stages (greet, ask, bye) with greet→ask "next" and
// the reverse rules ask→bye "loop" and bye→ask "loop", the shape under which a rule label is drawn over a target handle. Connects and
// selections are recorded on the returned object so the script can read what the canvas reported.
import { flushSync, mount, unmount } from 'svelte';
import ConversationCanvas from '../../components/flow/ConversationCanvas.svelte';
import { buildConversationCanvas } from '../../flow/conversation-canvas';

export interface CanvasHarness {
  connects: Array<[string, string]>;
  selects: Array<string | null>;
  unmount: () => void;
}

export async function mountCanvas(target: HTMLElement, height = 600): Promise<CanvasHarness> {
  const nodes = [
    { id: 'conv', loc: 'conversations:demo', name: 'demo', description: 'Demo', data: { stageOrder: ['greet', 'ask', 'bye', 'end'] } },
    // 16px between neighbouring stages: a rule's label (centred between its two handles) is wider than that gap, so it sits over both.
    { id: 'greet', loc: 'conversations:demo:greet', name: 'greet', data: { position: { x: 20, y: 40 } } },
    { id: 'ask', loc: 'conversations:demo:ask', name: 'ask', data: { position: { x: 236, y: 40 } } },
    { id: 'bye', loc: 'conversations:demo:bye', name: 'bye', data: { position: { x: 452, y: 40 } } },
    // No rule touches it: its source handle is free of edge lines, so a drag can start there.
    { id: 'end', loc: 'conversations:demo:end', name: 'end', data: { position: { x: 668, y: 40 } } },
  ];
  const edges = [
    { id: 'r-greet-ask', name: 'next', sourceId: 'greet', targetId: 'ask', priority: 1 },
    { id: 'r-ask-bye', name: 'loop', sourceId: 'ask', targetId: 'bye', priority: 1 },
    { id: 'r-bye-ask', name: 'loop', sourceId: 'bye', targetId: 'ask', priority: 1 },
  ];
  const harness: CanvasHarness = { connects: [], selects: [], unmount: () => {} };
  const model = buildConversationCanvas(nodes, edges);
  const canvas = mount(ConversationCanvas, {
    target,
    props: {
      model,
      height,
      onSelect: (id: string | null) => harness.selects.push(id),
      onConnect: (s: string, t: string) => harness.connects.push([s, t]),
    },
  });
  flushSync();
  harness.unmount = () => unmount(canvas);
  return harness;
}
