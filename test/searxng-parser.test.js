import { expect, test, describe } from 'vitest'
import { parseSearchResults, decodeEntities } from '../src/searxng-parser'

const BASE = 'https://searx.example/search?q=test';

// Modeled on searx/templates/simple/macros.html + result_templates/default.html
const article = ({ url, title, content, thumbnail = '', extra = '' }) => `
<article class="result result-default category-general">
  ${thumbnail}
  <div class="result_inner"><a href="${url}" class="url_header" rel="noreferrer">
  <div class="favicon"><img loading="lazy" src="/favicon_proxy?h=x"></div>
  <div class="url_wrapper"><span class="url_o1"><span class="url_i1">${url}</span></span></div></a>
  <h3><a href="${url}" rel="noreferrer">${title}</a></h3>
  ${extra}
  <p class="content">
    ${content}
  </p>
</div>
<div class="engines"><span>google</span><a href="https://web.archive.org/web/${url}" class="cache_link">cached</a></div>
<div class="break"></div>
</article>`;

const page = (body) => `<!DOCTYPE html><html><head><title>q - SearXNG</title>
<script>var x = '<article class="result"><h3><a href="https://evil/">no</a></h3></article>';</script></head>
<body><div id="results"><div id="urls" role="main">${body}</div>
<div id="sidebar"><p>Suggestions</p></div></div></body></html>`;

describe('parseSearchResults', () => {
  test('extracts title, url and extract from each result', () => {
    const html = page(
      article({ url: 'https://en.wikipedia.org/wiki/Test', title: 'Test - <span class="highlight">Wikipedia</span>', content: 'A <span class="highlight">test</span> is an\n    assessment &amp; more.' }) +
      article({ url: 'https://example.com/a?b=1&amp;c=2', title: 'Example &#8211; &quot;Site&quot;', content: 'Second' })
    );

    const results = parseSearchResults(html, BASE);

    expect(results.map(({ title, url, extract, thumbnail }) => ({ title, url, extract, thumbnail }))).toEqual([
      { title: 'Test - Wikipedia', url: 'https://en.wikipedia.org/wiki/Test', extract: 'A test is an assessment & more.', thumbnail: null },
      { title: 'Example – "Site"', url: 'https://example.com/a?b=1&c=2', extract: 'Second', thumbnail: null },
    ]);
  });

  test('prefers the .content paragraph over earlier paragraphs and uses only real thumbnails', () => {
    const html = page(article({
      url: 'https://video.example/v',
      title: 'Video',
      content: 'Video description',
      thumbnail: '<a href="https://video.example/v" class="thumbnail_link"><img class="thumbnail_bg" src="/image_proxy?u=t"><img class="thumbnail" src="/image_proxy?u=t" loading="lazy"></a>',
      extra: '<p class="altlink"><a class="btn-collapse">show media</a></p>',
    }));

    const [result] = parseSearchResults(html, BASE);

    expect(result.extract).toBe('Video description');
    expect(result.thumbnail).toBe('https://searx.example/image_proxy?u=t');
  });

  test('skips results without a title or with javascript: links, and ignores scripts/comments', () => {
    const html = page(
      '<!-- <article class="result"><h3><a href="https://commented.out/">x</a></h3></article> -->' +
      article({ url: 'javascript:alert(1)', title: 'Bad', content: 'x' }) +
      '<article class="result"><p class="content">No heading</p></article>' +
      article({ url: '/relative/link', title: 'Relative', content: 'ok' })
    );

    const results = parseSearchResults(html, BASE);

    expect(results.map(r => r.url)).toEqual(['https://searx.example/relative/link']);
  });

  test('returns no results for pages without results', () => {
    expect(parseSearchResults(page('<div class="dialog-error">Too many requests</div>'), BASE)).toEqual([]);
    expect(parseSearchResults('', BASE)).toEqual([]);
  });
});

describe('decodeEntities', () => {
  test('decodes named, decimal and hex entities and leaves unknown ones alone', () => {
    expect(decodeEntities('&lt;a&gt; &#39;x&#x27; &unknown; &#xZZ;')).toBe("<a> 'x' &unknown; &#xZZ;");
  });
});
