import { expect, test, describe } from 'vitest'
import { detectBotWall, isSearxngResultsPage, parseSearchResults } from '../src/searxng-parser'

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

describe('detectBotWall', () => {
  test('recognises anti-bot challenge pages', () => {
    const anubis = '<title>Making sure you&#39;re not a bot!</title><script id="anubis_challenge" type="application/json">{}</script>';
    expect(detectBotWall({ html: anubis, status: 200 })).toBe('Anubis');
    expect(detectBotWall({ html: anubis, status: 403 })).toBe('Anubis');
    expect(detectBotWall({ html: 'Checking you are not a bot', status: 418 })).toBe('go-away');
    expect(detectBotWall({ html: '<p>Captcha</p>', url: 'https://searx.example/portico?q=x&captcha_policy=abc' })).toBe('SearXNG captcha');
    expect(detectBotWall({ html: 'Forbidden: browser verification required', status: 403 })).toBe('browser verification');
  });

  test('leaves ordinary SearXNG pages and errors alone', () => {
    expect(detectBotWall({ html: page(article({ url: 'https://a.example/', title: 'A', content: 'a' })), url: BASE })).toBeNull();
    expect(detectBotWall({ html: 'Too Many Requests', status: 429, url: BASE })).toBeNull();
  });
});

describe('isSearxngResultsPage', () => {
  test('tells an empty results page from a decoy page', () => {
    expect(isSearxngResultsPage(page(''))).toBe(true);
    expect(isSearxngResultsPage('<html><body><p>Astonished and rather sadly. Zoophagous.</p></body></html>')).toBe(false);
  });
});
