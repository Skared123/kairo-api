import { decodeEntities, htmlToText } from './html-to-text.js';

describe('decodeEntities', () => {
  it('decodes the common named entities and every numeric one', () => {
    expect(decodeEntities('Q&amp;A &lt;team&gt; &quot;remote&quot; &#39;now&#39; &#x2014; caf&#233;')).toBe(
      'Q&A <team> "remote" \'now\' — café',
    );
  });

  it('leaves unknown or invalid entities alone', () => {
    expect(decodeEntities('&unknown; &#0; &#x110000; & alone')).toBe('&unknown; &#0; &#x110000; & alone');
  });
});

describe('htmlToText', () => {
  it('keeps paragraphs, headings and list items as lines', () => {
    const html =
      '<h2>About us</h2><p>We build <strong>robots</strong>.</p>' +
      '<p>Requirements:</p><ul><li>TypeScript</li><li>NestJS</li></ul>';
    expect(htmlToText(html)).toBe('About us\n\nWe build robots.\n\nRequirements:\n\n- TypeScript\n- NestJS');
  });

  it('turns line breaks into new lines and squeezes spaces', () => {
    expect(htmlToText('Remote&nbsp;&nbsp;first<br>Mexico <br/>   or  US')).toBe('Remote first\nMexico\nor US');
  });

  it('drops scripts and styles with their content, and every other tag', () => {
    expect(
      htmlToText('<style>p{}</style><script>alert(1)</script><span class="x">Hello</span> <a href="#">there</a>'),
    ).toBe('Hello there');
  });

  it('reads HTML sent with its tags as entities, as Greenhouse does, in two passes', () => {
    const escaped = '&lt;p&gt;Fish &amp;amp; chips&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;/ul&gt;';
    expect(htmlToText(htmlToText(escaped))).toBe('Fish & chips\n\n- Go');
  });
});
