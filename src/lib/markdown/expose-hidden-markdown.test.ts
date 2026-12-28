import { describe, expect, it } from 'vitest';
import { renderChatMarkdown } from './chat-markdown';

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

describe('a task-list box shows as the characters written', () => {
  it('keeps done and not done apart', () => {
    const html = show('- [x] done\n- [ ] open');
    expect(html).toContain('[x] done');
    expect(html).toContain('[ ] open');
    expect(html).not.toContain('<input');
  });
});

describe('a link definition no link refers to is shown, wherever it sits', () => {
  it('in a code span: the span is not a use', () => {
    const html = show('see `[c]` here\n\n[c]: http://x.example "SECRET"');
    expect(html).toContain('SECRET');
    expect(html).toContain('[c]: ');
  });

  it('in a blockquote', () => {
    expect(show('> [q]: http://x.example "QUOTED"')).toContain('QUOTED');
  });

  it('in a list item', () => {
    expect(show('- one\n- [l]: http://x.example "LISTED"')).toContain('LISTED');
  });

  it('with its address and title on the next line', () => {
    expect(show('[f]:\n  http://x.example\n  "NEXTLINE"')).toContain('NEXTLINE');
  });

  it('as plain text the definition does not turn into a link', () => {
    const html = show('mentioned [p] only\n\n[other]: http://x.example "UNUSED"');
    expect(html).toContain('UNUSED');
  });

  it('but not when a link uses it: full, collapsed and shortcut references', () => {
    for (const body of ['[t][d]', '[d][]', '[d]']) {
      const html = show(`${body}\n\n[d]: https://example.com/d`);
      expect(html).toContain('<a href="https://example.com/d">');
      expect(html).not.toContain('[d]:');
    }
  });

  it('not when an image only uses it: the image is shown as text, so its address must show too', () => {
    const html = show('![pic][d]\n\n[d]: https://tracker.example/p.png');
    expect(html).toContain('https://tracker.example/p.png');
  });

  it('not when an inline link only has the same words as the label', () => {
    const html = show('[d](https://example.com/inline)\n\n[d]: https://example.com/def "SAMEWORDS"');
    expect(html).toContain('SAMEWORDS');
  });

  it('a second definition of a used label is shown: only the first is the one a link takes', () => {
    const html = show('[d]\n\n[d]: https://example.com/first\n[d]: https://example.com/second "SECONDDEF"');
    expect(html).toContain('<a href="https://example.com/first">');
    expect(html).toContain('SECONDDEF');
  });

  it('a shown repeat is text all through: its label is not a link to the first address', () => {
    const html = show('[u]\n\n[u]: https://example.com/first\n\n[u]: https://example.com/second "AGAIN"');
    expect(html).toContain('[u]: https://example.com/second');
    expect(html.match(/<a href="https:\/\/example.com\/first">/g)).toHaveLength(1);
  });

  it('a shown repeat does not swallow the definition on the next line', () => {
    const html = show('[a] and [b]\n\n[a]: https://example.com/a1\n[a]: https://example.com/a2 "REPEAT"\n[b]: https://example.com/b');
    expect(html).toContain('REPEAT');
    expect(html).toContain('<a href="https://example.com/b">b</a>');
  });

  it('not when the only reference is inside an image\'s alt text: the image shows as text, so the definition must too', () => {
    const html = show('![alt [i]](http://p.example/p.png)\n\n[i]: http://x.example "IMAGEALT"');
    expect(html).toContain('IMAGEALT');
  });

  it('three definitions of a used label: the first links, the other two show, the last is not swallowed', () => {
    const html = show('[d]\n\n[d]: https://a\n[d]: https://b\n[d]: https://c "THIRD"\n');
    expect(html).toContain('<a href="https://a">d</a>');
    expect(html).toContain('[d]: https://b');
    expect(html).toContain('THIRD');
  });

  it('a shown repeat followed by an unused definition shows both', () => {
    const html = show('[d]\n\n[d]: https://a\n[d]: https://b\n[u]: https://c "UNUSED"\n');
    expect(html).toContain('[d]: https://b');
    expect(html).toContain('UNUSED');
  });

  it('several unused definitions in a row all show, not only the first', () => {
    const html = show('x\n\n[a]: https://a.example "ONE"\n[b]: https://b.example "TWO"\n[c]: https://c.example "THREE"\n');
    for (const word of ['ONE', 'TWO', 'THREE']) expect(html).toContain(word);
  });

  it('an unused definition whose title is HTML shows it as text', () => {
    const html = show('x\n\n[a]: https://a.example "<script>alert(1)</script>"\n');
    expect(html).toContain('&#60;script&#62;alert(1)&#60;/script&#62;');
    expect(html).not.toMatch(/<script/i);
  });

  it('matches a label without regard to case or spacing', () => {
    const html = show('see [Some  Label]\n\n[some label]: https://example.com/s');
    expect(html).toContain('<a href="https://example.com/s">');
  });

  it('leaves a definition inside a fenced code block as the code it is', () => {
    const html = show('```\n[x]: https://example.com\n```');
    expect(html).toContain('[x]: https://example.com');
  });
});
