// portal#3176: a refused Approve is still on screen when the reload after it fails. Only a real browser with real
// SvelteKit can show this: a failed `__data.json` makes kit load a new document, or show an error page.
// The real portal in vite dev, against a synthetic GraphQL server in this process. No API, DB or credentials.
import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const REFUSAL = 'This node changed after you opened it, so nothing was approved. Review the current revision, then approve it.';
const MEMORY = { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null, class: 'knowledge', isEncrypted: false };
const NODE_PATH = '/app/memories/mem-A/nodes/leaf-pk';
const user = { id: 'u1', githubUsername: null, name: 'Fixture User', avatarUrl: null, email: 'fixture@example.invalid', roles: [], handle: 'fixture' };

let asQuestion = false;
let approvals = 0;
let nodeFails = false;
const node = () => ({
  role: asQuestion ? 'question' : 'info',
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Fixture node', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [], memory: MEMORY,
});
const question = () => ({
  id: 'q-1', urn: 'hrn:node:acme.com:mem-a:q', portalUrl: null, code: 'Q1', title: 'Which one?', background: null, whyNow: null, priority: 'NORMAL',
  tier: 'APPROVED', authorizes: false, state: 'ANSWERED_UNCONFIRMED', answered: true, revSeq: 4, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: '2026-11-18T10:00:00Z', answeredAt: '2026-11-18T11:00:00Z', options: [],
  recommendation: null, noRecommendationReason: null, answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  deciders: [], assignee: null, effectiveAssignee: null, askedBy: null, withdrawn: null,
});
const unanswered = new Set();
function answer(name) {
  if (name === 'Me' || /^Me[A-Z]/.test(name)) return { data: { me: user } };
  if (nodeFails && /^Node(ById)?$/.test(name)) return { data: null, errors: [{ message: 'fixture' }] };
  if (name === 'ApproveNode') {
    approvals++;
    return { data: null, errors: [{ message: 'fixture', extensions: { code: 'REVISION_MISMATCH' } }] };
  }
  if (/^Node(ById)?$/.test(name)) return { data: { node: node() } };
  if (name === 'NodeApproval') return { data: { node: { id: 'leaf-pk', revision: 4, approvalStatus: { state: 'NOT_APPROVED', approval: null } } } };
  if (name === 'QuestionCard' || name === 'QuestionByRef') return { data: { question: question() } };
  if (name === 'SelfMemoryAccess' || name === 'SelfCanWrite') return { data: { effectiveAccess: { canWrite: true, canManage: false } } };
  if (name === 'CommentThreads') return { data: { commentThreads: { total: 0, items: [] } } };
  if (name === 'NodeCommentSummary') return { data: { node: { id: 'leaf-pk', revision: 4, memory: MEMORY, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } } };
  if (name === 'NodeRevisionsPage') return { data: { nodeRevisionsPage: { items: [], total: 0, hasMore: false } } };
  if (name === 'Memories') return { data: { memories: { items: [], total: 0, hasMore: false } } };
  if (name === 'OrganizationsNav') return { data: { organizations: { items: [], total: 0, hasMore: false } } };
  if (name === 'Memory' || name === 'MemoryLayout' || name === 'MemoryById') return { data: { memory: MEMORY } };
  unanswered.add(name);
  return { data: null, errors: [{ message: 'not in this fixture' }] };
}
const api = createHttpServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    let name = '';
    try { name = /(?:query|mutation)\s+(\w+)/.exec(JSON.parse(body).query)?.[1] ?? ''; } catch { /* not GraphQL */ }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer(name)));
  });
});
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.x`;
let server, browser;
try {
  await new Promise((done) => api.listen(0, '127.0.0.1', done));
  process.env.LOCAL_SERVER_URL = process.env.PUBLIC_SERVER_URL = `http://127.0.0.1:${api.address().port}`;
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
  browser = await chromium.launch({ headless: true });
  const shots = process.env.SHOTS_DIR;

  const hydrated = (page, timeout = 30_000) => page.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { timeout });
  async function open(width, firstPaint = 30_000) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    // Always dark: the server renders without the class, so its arrival says the page has hydrated.
    await context.addInitScript(() => localStorage.setItem('theme', 'dark'));
    await context.addCookies([{ name: 'hadron_token', value: jwt, url: origin }]);
    const page = await context.newPage();
    const response = await page.goto(origin + NODE_PATH, { timeout: firstPaint });
    // Telling kit's reload fallback from any other arrival needs the same-origin referrer this policy keeps.
    assert.equal(response.headers()['referrer-policy'], 'strict-origin-when-cross-origin');
    await hydrated(page, firstPaint);
    // Off a question node, Approve sits in the header's status popup: open it, as a reader would.
    if (!asQuestion) await page.getByTestId('status-icon-approval').click();
    await page.getByTestId('approve-revision').waitFor({ timeout: firstPaint });
    return { context, page };
  }
  // Warm vite's dependency scan: its first pass reloads the page under the test.
  for (const q of [false, true]) { asQuestion = q; const { context } = await open(1280, 180_000); await context.close(); }

  // The control: a reload that succeeds keeps the refusal on the page and leaves no copy behind.
  for (const card of [false, true]) {
    const label = `${card ? 'card' : 'panel'}, the reload succeeds`;
    asQuestion = card; approvals = 0;
    const { context, page } = await open(1280);
    const reloaded = page.waitForResponse((r) => r.url().includes('__data.json'));
    await page.getByTestId('approve-revision').click();
    await reloaded;
    const alert = page.locator('[role=alert]').filter({ hasText: REFUSAL });
    await alert.waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => sessionStorage.getItem('portal:approve-refusal') === null, null, { timeout: 5_000 });
    assert.equal(await alert.count(), 1, `${label}: said once`);
    assert.equal(approvals, 1, `${label}: one approveNode request`);
    await page.reload();
    await hydrated(page);
    assert.equal(await page.getByText(REFUSAL).count(), 0, `${label}: gone after a further reload`);
    console.log(`ok - ${label}`);
    await context.close();
  }
  // A full-page departure while the reload is still out leaves no copy behind for a later visit.
  {
    const label = 'panel, a full-page departure';
    asQuestion = false; approvals = 0;
    const { context, page } = await open(1280);
    await page.route('**/__data.json*', () => {});
    await page.getByTestId('approve-revision').click();
    await page.waitForFunction(() => sessionStorage.getItem('portal:approve-refusal') !== null);
    await page.goto(`${origin}/app/dashboard`);
    await page.waitForFunction(() => sessionStorage.getItem('portal:approve-refusal') === null, null, { timeout: 15_000 });
    console.log(`ok - ${label}`);
    await context.close();
  }
  // A client-side departure destroys the node page, and with it anything the page itself registered.
  {
    const label = 'panel, a client-side departure';
    asQuestion = false; approvals = 0;
    const { context, page } = await open(1280);
    await page.route('**/nodes/leaf-pk/__data.json*', () => {});
    let documents = 0;
    page.on('request', (r) => { if (r.isNavigationRequest()) documents++; });
    await page.getByTestId('approve-revision').click();
    await page.waitForFunction(() => sessionStorage.getItem('portal:approve-refusal') !== null);
    await page.getByRole('link', { name: 'Apps', exact: true }).first().click();
    await page.waitForURL(`${origin}/app/apps`);
    await page.waitForFunction(() => sessionStorage.getItem('portal:approve-refusal') === null, null, { timeout: 10_000 });
    assert.equal(documents, 0, `${label}: client-side`);
    console.log(`ok - ${label}`);
    await context.close();
  }
  // Leaving the site while the reload is out, then coming back to the node, is not the reload's own new document.
  for (const back of ['the back button', 'the address', 'the back button onto an error page']) {
    const label = `panel, away and back by ${back}`;
    asQuestion = false; approvals = 0;
    const { context, page } = await open(1280);
    await page.route('**/__data.json*', () => {});
    await page.getByTestId('approve-revision').click();
    await page.waitForFunction(() => sessionStorage.getItem('portal:approve-refusal') !== null);
    await page.goto('about:blank');
    await page.unroute('**/__data.json*');
    nodeFails = back.endsWith('error page');
    // Back is otherwise served from the HTTP cache; routing turns that off, so the server renders (and fails) again.
    if (nodeFails) await page.route(`**${NODE_PATH}`, (route) => route.continue());
    if (back === 'the address') await page.goto(origin + NODE_PATH);
    else await page.goBack();
    if (nodeFails) await page.getByTestId('approve-refusal-page').waitFor({ state: 'attached' });
    else await page.getByTestId('approve-revision').waitFor({ state: 'attached' });
    await hydrated(page);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('portal:approve-refusal')), null, `${label}: nothing kept`);
    nodeFails = false;
    assert.equal(await page.getByText(REFUSAL).count(), 0, `${label}: not shown`);
    console.log(`ok - ${label}`);
    await context.close();
  }
  for (const card of [false, true]) {
    for (const failure of ['abort', '500']) {
      for (const [intercept, fallback] of [['every', 'new-document'], ['first', 'error-page']]) {
        const label = `${card ? 'card' : 'panel'}, __data.json ${failure}, ${intercept} request`;
        asQuestion = card; approvals = 0;
        const { context, page } = await open(intercept === 'first' ? 390 : 1280);
        const dark = failure === '500';
        let failed = 0;
        await page.route('**/__data.json*', (route) => {
          if (intercept === 'first' && failed > 0) return route.continue();
          failed++;
          return failure === 'abort' ? route.abort() : route.fulfill({ status: 500, contentType: 'text/plain', body: 'synthetic' });
        });
        let documents = 0;
        page.on('request', (r) => { if (r.isNavigationRequest()) documents++; });
        // The old page says it too, until kit's new document replaces it: look only after that one has arrived.
        const arrived = fallback === 'new-document' ? page.waitForEvent('load') : null;
        await page.getByTestId('approve-revision').click();
        await arrived;
        // By attribute, not by role: the status popup's copy is `aria-hidden` (the page's announcer says it instead).
        const alert = page.locator('[role=alert]').filter({ hasText: REFUSAL });
        if (fallback === 'error-page') await page.getByTestId('approve-refusal-page').filter({ hasText: REFUSAL }).waitFor({ timeout: 15_000 });
        await alert.waitFor({ timeout: 15_000 });
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(500);
        assert.equal(await alert.count(), 1, `${label}: said once`);
        assert.ok(failed > 0, `${label}: the reload did fail`);
        assert.equal(await alert.isVisible(), true, `${label}: on screen`);
        if (!card && fallback === 'new-document') assert.equal(await page.getByTestId('status-outcome-announcer').textContent(), REFUSAL, `${label}: announced`);
        assert.equal(approvals, 1, `${label}: one approveNode request`);
        // Which of kit's two fallbacks this was, so the check cannot pass on a reload that never failed.
        assert.equal(documents, fallback === 'new-document' ? 1 : 0, `${label}: new document`);
        assert.equal(await page.getByTestId('approve-revision').count(), fallback === 'new-document' ? 1 : 0, `${label}: the page, or the error page`);
        if (card && fallback === 'new-document') assert.equal(await page.getByTestId('question-approval-error').textContent(), REFUSAL, `${label}: in the card`);
        if (shots) await alert.scrollIntoViewIfNeeded().then(() => page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark)).then(() => page.screenshot({ path: `${shots}/${card ? 'card' : 'panel'}-${failure}-${intercept}.png` }));
        // One document only. Nothing is left to show, which also holds before the next document has hydrated.
        assert.equal(await page.evaluate(() => sessionStorage.getItem('portal:approve-refusal')), null, `${label}: read once`);
        await page.unroute('**/__data.json*');
        await page.reload();
        await hydrated(page);
        assert.equal(await page.getByText(REFUSAL).count(), 0, `${label}: gone after a further reload, shown or hidden`);
        assert.equal(approvals, 1, `${label}: still one approveNode request`);
        console.log(`ok - ${label}`);
        await context.close();
      }
    }
  }
} finally {
  if (unanswered.size) console.log(`fixture left unanswered: ${[...unanswered].sort().join(', ')}`);
  await Promise.allSettled([browser?.close(), server?.close(), new Promise((done) => api.close(done))]);
}
