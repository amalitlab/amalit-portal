<script lang="ts">
  // portal#2697: the memory's graph on the bounded route. At most 5,000 nodes and 20,000 links (the server's cap), the most recently
  // changed first; nothing beyond, no zoom that loads more. Loaded here, in the browser, only when the Graph tab opens, through the
  // portal proxy (`/api/memories/:id/graph`): the browser never holds the token. The portal lays out and draws what it receives with
  // vis-network, as before.
  import { onDestroy, tick, untrack } from 'svelte';
  import { t } from '$lib/i18n/t';
  import LiveRegion from './LiveRegion.svelte';
  import { graphState } from './GraphState.svelte';
  import {
    classifyGraphAnswer,
    cutNotices,
    failureText,
    hiddenOnlyNotice,
    countLabel,
    kindColors,
    labelsDrawn,
    outOfSetNotice,
    parseGraphRoute,
    visibleGraph,
    type GraphFailure,
    type GraphRoute,
  } from '$lib/graph/bounded';

  let { memoryId, basePath, focusId }: { memoryId: string; basePath: string; focusId?: string } = $props();

  type Phase = { kind: 'loading' } | { kind: 'ready'; route: GraphRoute } | { kind: 'failed'; failure: GraphFailure };
  let phase = $state<Phase>({ kind: 'loading' });
  let showHidden = $state(false);
  let retryIn = $state(0);
  // True once a 429 wait has run out: said once, in the live region, so the end of the wait is announced (the ticking line is not).
  let retryReady = $state(false);
  let selectedId = $state<string | null>(null);

  type Detail = { kind: 'loading' } | { kind: 'ready'; abstract: string | null; sealed: boolean } | { kind: 'missing' } | { kind: 'failed' };
  let detail = $state<Detail>({ kind: 'loading' });

  let container = $state<HTMLDivElement | undefined>();
  let detailsEl = $state<HTMLDivElement | undefined>();
  let destroyed = false;
  let loadSeq = 0;
  let loadAbort: AbortController | null = null;
  let detailSeq = 0;
  let detailAbort: AbortController | null = null;
  let countdown: ReturnType<typeof setInterval> | null = null;
  let labelTimer: ReturnType<typeof setTimeout> | null = null;
  let drawSeq = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let network: any;
  let labelsOn = true;

  const route = $derived(phase.kind === 'ready' ? phase.route : null);
  const view = $derived(route ? visibleGraph(route, showHidden) : null);
  const ids = $derived(new Set(route?.nodes.map((n) => n.id) ?? []));
  const notices = $derived(route ? cutNotices(route) : []);
  // Details only for a node the graph draws: turning a type off closes the panel of a node that went with it.
  const selectedNode = $derived(selectedId ? (view?.nodes.find((n) => n.id === selectedId) ?? null) : null);
  // Colours are by every kind the route returned (more than the legend lists: it shows only the kinds drawn), so the hidden-types toggle never moves one.
  const colors = $derived(kindColors((route?.nodes ?? []).map((n) => n.kind)));
  const kindList = $derived([...new Set((view?.nodes ?? []).map((n) => n.kind))].sort());

  // The page was pointed at a node (`?focus=`, or search hits) that the returned set does not hold: said, never a silent miss.
  const outOfSet = $derived.by(() => {
    if (!route) return false;
    if (focusId && !ids.has(focusId)) return true;
    // A search whose hits are not all in the set: the ones outside are not drawn, and that is said.
    const hits = graphState.searchResultNodeIds;
    return hits !== null && hits.size > 0 && [...hits].some((id) => !ids.has(id));
  });
  // `?focus=` on a node that is in the set but of a hidden type, with the toggle off.
  const focusHidden = $derived(!!route && !!view && !!focusId && ids.has(focusId) && !view.nodes.some((n) => n.id === focusId));

  function stopCountdown() {
    if (countdown) clearInterval(countdown);
    countdown = null;
  }

  async function load() {
    const seq = ++loadSeq;
    loadAbort?.abort();
    const abort = new AbortController();
    loadAbort = abort;
    stopCountdown();
    retryReady = false;
    phase = { kind: 'loading' };
    let res: Response;
    try {
      res = await fetch(`/api/memories/${encodeURIComponent(memoryId)}/graph`, { signal: abort.signal, headers: { Accept: 'application/json' } });
    } catch {
      if (abort.signal.aborted || destroyed || seq !== loadSeq) return;
      phase = { kind: 'failed', failure: { kind: 'network' } };
      return;
    }
    let body: unknown = null;
    try { body = res.status === 429 ? null : await res.json(); } catch { body = null; }
    // The answer of a request nobody waits for any more (the person left, or asked again) is dropped.
    if (abort.signal.aborted || destroyed || seq !== loadSeq) return;
    if (res.status === 200) {
      const parsed = parseGraphRoute(body);
      phase = parsed ? { kind: 'ready', route: parsed } : { kind: 'failed', failure: { kind: 'fault' } };
      return;
    }
    const failure = classifyGraphAnswer(res.status, body, res.headers.get('retry-after'));
    phase = { kind: 'failed', failure };
    if (failure.kind === 'rate-limited') {
      // No retry sooner than the server said, and none by itself: the button waits, the person decides.
      retryIn = failure.retryAfterSeconds ?? 60;
      countdown = setInterval(() => {
        retryIn = Math.max(0, retryIn - 1);
        if (retryIn === 0) {
          stopCountdown();
          retryReady = true;
        }
      }, 1000);
    }
  }

  // The request fires once, when the Graph tab opens (this component mounts); nothing else triggers it.
  $effect(() => {
    void memoryId;
    untrack(() => { void load(); });
    return () => {
      loadAbort?.abort();
      stopCountdown();
    };
  });

  // `fromCanvas`: only a click on the graph moves focus to the details; a row picked in the tree or table keeps the focus where it is.
  async function select(id: string, fromCanvas = false) {
    selectedId = id;
    graphState.selectedNodeId = id;
    const seq = ++detailSeq;
    detailAbort?.abort();
    const abort = new AbortController();
    detailAbort = abort;
    detail = { kind: 'loading' };
    if (fromCanvas) {
      await tick();
      if (destroyed || seq !== detailSeq) return;
      detailsEl?.focus();
    }
    try {
      const res = await fetch(`/api/memories/${encodeURIComponent(memoryId)}/graph/node/${encodeURIComponent(id)}`, { signal: abort.signal });
      const body = (await res.json()) as { found?: boolean; node?: { abstract: string | null; sealed: boolean } };
      if (abort.signal.aborted || destroyed || seq !== detailSeq) return;
      if (!res.ok) detail = { kind: 'failed' };
      else if (!body.found || !body.node) detail = { kind: 'missing' };
      else detail = { kind: 'ready', abstract: body.node.sealed ? null : body.node.abstract, sealed: body.node.sealed === true };
    } catch {
      if (abort.signal.aborted || destroyed || seq !== detailSeq) return;
      detail = { kind: 'failed' };
    }
  }

  // Escape closes the details and hands focus back to the graph, so a keyboard user is not left on an element that has gone.
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !selectedNode) return;
    e.preventDefault();
    close();
  }

  // Closing by any route (Escape, the close button) hands focus back to the graph: the element that had it is about to go.
  function close() {
    const hadFocus = !!detailsEl && detailsEl.contains(document.activeElement);
    detailAbort?.abort();
    // The selection is shared with the tree and the table: only the one this pane set is cleared.
    if (graphState.selectedNodeId === selectedId) graphState.selectedNodeId = null;
    selectedId = null;
    try { network?.unselectAll(); } catch { /* torn down */ }
    if (hadFocus) void tick().then(() => { if (!destroyed && container?.isConnected) container.focus(); });
  }

  const fmt = (n: number) => n.toLocaleString('en-US');

  /** Labels cost a draw per node: only while at most LABEL_BUDGET nodes are inside the view. */
  function updateLabels() {
    if (!network || !container) return;
    try {
      const scale = network.getScale();
      const centre = network.getViewPosition();
      const box = container.getBoundingClientRect();
      const halfW = box.width / 2 / scale;
      const halfH = box.height / 2 / scale;
      const positions = network.getPositions() as Record<string, { x: number; y: number }>;
      let inView = 0;
      for (const id in positions) {
        const p = positions[id]!;
        if (Math.abs(p.x - centre.x) <= halfW && Math.abs(p.y - centre.y) <= halfH) inView++;
      }
      const draw = labelsDrawn(inView);
      if (draw === labelsOn) return;
      labelsOn = draw;
      network.setOptions({ nodes: { font: { size: draw ? 12 : 0 } } });
    } catch { /* torn down */ }
  }
  function scheduleLabels() {
    if (labelTimer) clearTimeout(labelTimer);
    labelTimer = setTimeout(() => { labelTimer = null; updateLabels(); }, 120);
  }

  function teardownNetwork() {
    drawSeq++;
    if (labelTimer) clearTimeout(labelTimer);
    labelTimer = null;
    // vis-network owns a canvas, a resize listener and a render loop; none of it is Svelte's to collect. Teardown must not throw.
    try { network?.destroy(); } catch { /* already destroyed */ }
    network = undefined;
  }

  function focusIn(id: string) {
    if (!network || !ids.has(id)) return;
    try {
      network.selectNodes([id]);
      network.focus(id, { scale: 1.2, animation: false });
    } catch { /* torn down */ }
  }

  async function draw(el: HTMLDivElement, graph: NonNullable<typeof view>) {
    const seq = ++drawSeq;
    const vis = await import('vis-network/standalone');
    // An async mount keeps running after the component has gone, so every line after the await is guarded.
    if (destroyed || seq !== drawSeq || !el.isConnected) return;
    const palette = kindColors((route?.nodes ?? graph.nodes).map((n) => n.kind));
    const colorOfKind = (kind: string) => palette.get(kind)!;
    const dark = document.documentElement.classList.contains('dark');
    const big = graph.nodes.length > 300;
    labelsOn = labelsDrawn(graph.nodes.length);
    const nodes = new vis.DataSet(
      graph.nodes.map((n) => ({
        id: n.id,
        label: n.name.length > 40 ? `${n.name.slice(0, 37)}...` : n.name,
        title: undefined,
        shape: 'dot',
        size: 10,
        color: { background: colorOfKind(n.kind), border: colorOfKind(n.kind), highlight: { background: colorOfKind(n.kind), border: dark ? '#f0f6fc' : '#18181b' } },
      })),
    );
    const edges = new vis.DataSet(graph.edges.map((e, i) => ({ id: `e${i}`, from: e.from, to: e.to })));
    network = new vis.Network(el, { nodes, edges }, {
      layout: { improvedLayout: !big },
      physics: {
        enabled: true,
        solver: big ? 'barnesHut' : 'forceAtlas2Based',
        stabilization: { iterations: big ? 150 : 300 },
      },
      interaction: { hover: false, tooltipDelay: 200, zoomView: true, dragView: true },
      nodes: { font: { size: labelsOn ? 12 : 0, color: dark ? '#c9d1d9' : '#27272a', face: '-apple-system, BlinkMacSystemFont, sans-serif' }, borderWidth: 1 },
      // Always straight: a curve is a bezier per link per frame.
      edges: { smooth: false, width: 1, arrows: { to: { enabled: false } }, color: { color: dark ? '#484f58' : '#a1a1aa', highlight: '#58a6ff' } },
    });
    network.on('click', (params: { nodes: string[] }) => {
      if (params.nodes.length > 0) void select(params.nodes[0]!, true);
      else close();
    });
    network.on('zoom', scheduleLabels);
    network.on('dragEnd', scheduleLabels);
    network.once('stabilizationIterationsDone', () => {
      if (!network) return;
      // Settled: freeze the layout so a focused node does not drift back out of view.
      network.setOptions({ physics: { enabled: false } });
      const target = graphState.selectedNodeId ?? focusId;
      if (target && ids.has(target)) focusIn(target);
      else network.fit({ animation: false });
      updateLabels();
    });
  }

  $effect(() => {
    const g = view;
    const el = container;
    if (!g || !el || g.nodes.length === 0) return;
    untrack(() => { void draw(el, g); });
    return () => { teardownNetwork(); };
  });

  // A row picked in the tree or table (shared state) highlights the node here when it is in the set; one that is not does nothing.
  $effect(() => {
    const id = graphState.selectedNodeId;
    if (!route) return;
    untrack(() => {
      if (id === null || id === selectedId || !ids.has(id)) return;
      selectedId = id;
      focusIn(id);
      void select(id);
    });
  });

  onDestroy(() => {
    destroyed = true;
    loadAbort?.abort();
    detailAbort?.abort();
    stopCountdown();
    teardownNetwork();
  });

  const showToggle = $derived(!!route && route.nodes.length > 0);
  const retryable = $derived(phase.kind === 'failed' && ['network', 'fault', 'rate-limited', 'bad-limit'].includes(phase.failure.kind));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section onkeydown={onKeydown} class="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" data-testid="graph-pane" aria-label={t('graph.pane', 'Graph')}>
  {#if showToggle || (view && view.nodes.length > 0)}
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-200 px-4 py-2 text-sm dark:border-zinc-800">
    {#if showToggle}
      <label class="flex items-center gap-2 text-zinc-700 dark:text-zinc-300">
        <input type="checkbox" bind:checked={showHidden} class="rounded border-zinc-300 text-indigo-500 focus:ring-indigo-500 dark:border-zinc-600 dark:bg-zinc-800" />
        {t('graph.show-hidden', 'Show record, system and comment nodes')}
      </label>
    {/if}
    {#if view && view.nodes.length > 0}
      <button type="button" onclick={() => network?.fit()} class="ml-auto rounded-lg border border-zinc-300 px-3 py-1 text-sm text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{t('graph.fit', 'Fit')}</button>
    {/if}
  </div>
  {/if}

  <LiveRegion data-testid="graph-notices">
    {#if notices.length > 0}
      <div data-testid="graph-cut-bar" class="space-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        {#each notices as notice (notice)}
          <p data-testid="graph-cut-notice">{notice}</p>
        {/each}
      </div>
    {/if}
    {#if outOfSet && route}
      <p data-testid="graph-out-of-set" class="border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">{outOfSetNotice(route.limits.nodes, route.truncated.nodes)}</p>
    {/if}
    {#if focusHidden}
      <p data-testid="graph-focus-hidden" class="border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">{t('graph.focus-hidden', 'That node is of a hidden type. Show record, system and comment nodes to see it in the graph.')}</p>
    {/if}
    {#if view && route && route.nodes.length > 0 && view.nodes.length === 0 && view.hiddenCount > 0}
      <p data-testid="graph-hidden-only" class="px-4 py-3 text-sm text-zinc-700 dark:text-zinc-300">{hiddenOnlyNotice()}</p>
    {/if}
    {#if phase.kind === 'loading'}
      <p data-testid="graph-loading" class="px-4 py-3 text-sm text-zinc-500 dark:text-zinc-400">{t('graph.loading', 'Loading the graph…')}</p>
    {/if}
    {#if route && route.nodes.length === 0}
      <p data-testid="graph-empty" class="px-4 py-3 text-sm text-zinc-700 dark:text-zinc-300">{t('graph.empty', 'This memory has no nodes to show.')}</p>
    {/if}
    {#if retryReady}
      <p data-testid="graph-retry-ready" class="px-4 py-3 text-sm text-zinc-700 dark:text-zinc-300">{t('graph.retry-ready', 'You can try again now.')}</p>
    {/if}
    {#if phase.kind === 'failed'}
      <p data-testid="graph-state" data-kind={phase.failure.kind} class="px-4 py-3 text-sm text-zinc-700 dark:text-zinc-300">
        {failureText(phase.failure)}
      </p>
    {/if}
  </LiveRegion>

  {#if phase.kind === 'failed'}
    <div class="px-4 pb-3">
      {#if phase.failure.kind === 'rate-limited'}
        <!-- Outside the live region on purpose: it changes every second and is not announced every second. -->
        {#if retryIn > 0}
          <p data-testid="graph-retry-in" class="mb-2 text-sm text-zinc-700 dark:text-zinc-300">{t('graph.retry-in', 'You can try again in {seconds} seconds.', { seconds: String(retryIn) })}</p>
        {/if}
      {/if}
      {#if phase.failure.kind === 'unauthenticated'}
        <a href={`/signin?redirect=${encodeURIComponent(`${basePath}/graph`)}`} class="inline-block rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{t('graph.sign-in', 'Sign in')}</a>
      {:else if retryable}
        <button type="button" data-testid="graph-retry" disabled={phase.failure.kind === 'rate-limited' && retryIn > 0} onclick={() => void load()} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800">{t('graph.retry', 'Try again')}</button>
      {/if}
    </div>
  {/if}

  {#if view && route && view.nodes.length > 0}
    <p class="px-4 pt-2 text-xs text-zinc-500 dark:text-zinc-400" data-testid="graph-count">
      {#if view.hiddenCount > 0}
        {t('graph.count-hidden-of', '{shown} of the {total} shown; record, system and comment nodes are hidden. Links shown: {links}.', { shown: fmt(view.nodes.length), total: countLabel(route.nodes.length, 'node'), links: fmt(view.edges.length) })}
      {:else}
        {t('graph.count-shown', '{shown} shown. Links shown: {links}.', { shown: countLabel(view.nodes.length, 'node'), links: fmt(view.edges.length) })}
      {/if}
      {t('graph.list-hint', 'The Nodes tab lists the same memory.')}
    </p>
    <ul class="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-2 text-xs text-zinc-700 dark:text-zinc-300" data-testid="graph-legend" aria-label={t('graph.legend', 'Node kinds')}>
      {#each kindList as kind (kind)}
        <li class="flex items-center gap-1.5"><svg class="size-2.5" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={colors.get(kind)} /></svg>{kind}</li>
      {/each}
    </ul>
    <div class="relative">
      <div bind:this={container} tabindex="-1" data-testid="graph-canvas" role="img" aria-label={t('graph.canvas-counts', 'Graph of {nodes} and {links}. The Nodes tab lists the same memory.', { nodes: countLabel(view.nodes.length, 'node'), links: countLabel(view.edges.length, 'link') })} class="h-[65vh] min-h-96 w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"></div>
      {#if selectedNode}
        <div bind:this={detailsEl} tabindex="-1" role="region" aria-label={t('graph.details', 'Node details')} data-testid="graph-details" class="focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 absolute right-3 top-3 max-h-[calc(100%-1.5rem)] w-80 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-lg border border-zinc-200 bg-white p-4 text-sm shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          <div class="flex items-start gap-2">
            <h2 class="min-w-0 flex-1 break-words font-semibold text-zinc-900 dark:text-white">{selectedNode.name}</h2>
            <a href={`${basePath}/nodes/${encodeURIComponent(selectedNode.id)}`} class="shrink-0 rounded border border-zinc-300 px-2 py-0.5 text-xs text-indigo-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-indigo-400 dark:hover:bg-zinc-800">{t('graph.open', 'Open')}</a>
            <button type="button" data-testid="graph-details-close" aria-label={t('graph.close', 'Close')} onclick={close} class="shrink-0 px-1 text-lg leading-none text-zinc-500 hover:text-zinc-900 dark:hover:text-white">&times;</button>
          </div>
          <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{selectedNode.kind}</p>
          <div class="mt-3 text-zinc-700 dark:text-zinc-300" data-testid="graph-detail-body">
            {#if detail.kind === 'loading'}
              {t('graph.detail.loading', 'Loading…')}
            {:else if detail.kind === 'failed'}
              {t('graph.detail.failed', 'The details could not be loaded.')}
            {:else if detail.kind === 'missing'}
              {t('graph.detail.missing', 'The details are not available for this node.')}
            {:else if detail.sealed}
              <span data-testid="graph-detail-sealed">{t('graph.detail.sealed', 'Encrypted. The summary of this node is locked without the key.')}</span>
            {:else if detail.abstract}
              {detail.abstract}
            {:else}
              {t('graph.detail.none', 'This node has no summary.')}
            {/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</section>
