import { describe, expect, it } from 'vitest';
import { renderChatMarkdown } from './chat-markdown';
import { exposeUnusedDefinitions } from './expose-hidden-markdown';

// portal#3712: a question's explanations are read by a person who answers on them. Whatever the author typed has to
// be on the page as written; markdown that displays nothing is how a decider misses what an agent reading it sees.
const show = (source: string) => renderChatMarkdown(source, { breaks: true, showHidden: true });

describe('showHidden: text the author typed is never dropped', () => {
  it('shows an HTML comment as text', () => {
    const html = show('Pick A.\n\n<!-- option A also grants deploys -->\n');
    expect(html).toContain('&lt;!-- option A also grants deploys --&gt;');
    expect(html).not.toContain('<!--');
  });

  it('shows a script tag as text, so nothing runs', () => {
    const html = show('Before\n\n<script>alert(1)</script>\n\nAfter');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toMatch(/<script/i);
  });

  it('shows inline HTML as text, around formatted words', () => {
    const html = show('a <b onclick="x()">bold</b> and **strong**');
    expect(html).toContain('&lt;b onclick=&quot;x()&quot;&gt;bold&lt;/b&gt;');
    expect(html).toContain('<strong>strong</strong>');
    expect(html).not.toMatch(/<b[ >]/);
  });

  it('shows an image as the text written, and makes no <img> to fetch', () => {
    const html = show('see ![the chart](https://tracker.example/pixel.png "t") now');
    expect(html).toContain('![the chart](https://tracker.example/pixel.png &quot;t&quot;)');
    expect(html).not.toMatch(/<img/i);
  });

  it('shows a link definition nothing refers to', () => {
    const html = show('Text\n\n[x]: https://example.com/a "hidden words"\n');
    expect(html).toContain('[x]:');
    expect(html).toContain('hidden words');
  });

  it('keeps a definition that something refers to working as a link', () => {
    const html = show('Read [the guide][g].\n\n[g]: https://example.com/guide\n');
    expect(html).toContain('<a href="https://example.com/guide">the guide</a>');
  });

  it('keeps single line breaks', () => {
    expect(show('one\ntwo')).toContain('one<br>two');
  });

  it('still formats a list, bold, inline code and a fenced block', () => {
    const html = show('- **bold** and `code`\n- two\n\n```sh\nls -la\n```\n');
    expect(html).toContain('<ul>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<pre><code class="language-sh">ls -la\n</code></pre>');
  });

  it('without showHidden, HTML still passes through (the other surfaces are unchanged)', () => {
    expect(renderChatMarkdown('<!-- c -->\n\nx')).toContain('<!-- c -->');
  });
});

describe('exposeUnusedDefinitions', () => {
  it('leaves a definition inside a fenced code block as it is', () => {
    const source = '```\n[x]: https://example.com\n```\n';
    expect(exposeUnusedDefinitions(source)).toBe(source);
  });

  it('matches a reference without regard to case or spacing', () => {
    const source = 'see [Some  Label]\n\n[some label]: https://example.com\n';
    expect(exposeUnusedDefinitions(source)).toBe(source);
  });

  it('escapes only the unused one', () => {
    const out = exposeUnusedDefinitions('[a][u]\n\n[u]: https://u.example\n[n]: https://n.example\n');
    expect(out).toContain('\n[u]: https://u.example');
    expect(out).toContain('\n\\[n]: https://n.example');
  });
});
