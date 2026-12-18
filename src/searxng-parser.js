/**
 * DOM-free parser for SearXNG HTML result pages.
 *
 * Service workers have no DOM (no DOMParser/document), so results are
 * extracted with string scanning instead. It targets every element with class "result", its
 * first <h3> (or .result-title) for the title and link, and its .content /
 * .result-content (falling back to the first <p>) for the extract.
 */

const OPEN_TAG_PATTERN = /<([a-zA-Z][\w-]*)(\s[^>]*)?>/g;
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
    laquo: '«', raquo: '»', middot: '·', copy: '©', reg: '®', trade: '™',
};

export function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
        if (entity[0] === '#') {
            const codePoint = entity[1].toLowerCase() === 'x'
                ? parseInt(entity.slice(2), 16)
                : parseInt(entity.slice(1), 10);
            try {
                return String.fromCodePoint(codePoint);
            } catch {
                return match;
            }
        }
        return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    });
}

/**
 * Equivalent of element.textContent.trim(), with runs of whitespace collapsed
 */
function textContent(html) {
    return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

function getAttribute(attributes, name) {
    // Finds `name=value` in a tag's attribute string (case-insensitive):
    //   (?:^|\s)        attribute name starts the string or follows whitespace,
    //                   so `href` doesn't match inside `data-href`
    //   ${name}\s*=\s*  the attribute name and `=`, optionally padded with spaces
    //   then one of three value forms, each captured in its own group:
    //   "([^"]*)"       group 1: double-quoted value, e.g. href="a b"
    //   '([^']*)'       group 2: single-quoted value, e.g. href='a b'
    //   ([^\s"'>]+)     group 3: unquoted value, up to whitespace, a quote, or `>`
    // Exactly one group matches, so the first non-undefined one is the value.
    // Note: `name` is interpolated unescaped, so it must not contain regex metacharacters.
    const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attributes || '');
    if (!match) return null;
    return decodeEntities(match[1] ?? match[2] ?? match[3]);
}

function hasClass(attributes, className) {
    const classes = getAttribute(attributes, 'class');
    return classes !== null && classes.split(/\s+/).includes(className);
}

/**
 * Given the index just past an element's opening tag, returns the index of its
 * matching closing tag (or the end of the html if it's never closed).
 */
function findClosingTag(html, tagName, contentStart) {
    const pattern = new RegExp(`<(/?)${tagName}\\b[^>]*>`, 'gi');
    pattern.lastIndex = contentStart;
    let depth = 1;
    let match;
    while ((match = pattern.exec(html)) !== null) {
        depth += match[1] ? -1 : 1;
        if (depth === 0) {
            return { innerEnd: match.index, outerEnd: pattern.lastIndex };
        }
    }
    return { innerEnd: html.length, outerEnd: html.length };
}

/**
 * Returns all elements (in document order, including nested ones) whose
 * opening tag satisfies `predicate(tagName, attributes)`.
 */
function findElements(html, predicate) {
    const elements = [];
    const pattern = new RegExp(OPEN_TAG_PATTERN.source, 'g');
    let match;
    while ((match = pattern.exec(html)) !== null) {
        const tagName = match[1].toLowerCase();
        const attributes = match[2] || '';
        if (!predicate(tagName, attributes)) continue;

        const contentStart = pattern.lastIndex;
        if (VOID_ELEMENTS.has(tagName) || attributes.trimEnd().endsWith('/')) {
            elements.push({ tagName, attributes, inner: '' });
            continue;
        }
        const { innerEnd } = findClosingTag(html, tagName, contentStart);
        elements.push({ tagName, attributes, inner: html.slice(contentStart, innerEnd) });
    }
    return elements;
}

function findFirstElement(html, predicate) {
    return findElements(html, predicate)[0] || null;
}

function resolveUrl(url, baseUrl) {
    try {
        return baseUrl ? new URL(url, baseUrl).href : new URL(url).href;
    } catch {
        return url;
    }
}

function parseResult(resultHtml, baseUrl) {
    const heading = findFirstElement(resultHtml, (tag, attrs) => tag === 'h3' || hasClass(attrs, 'result-title'));
    const title = heading ? textContent(heading.inner) : '';
    if (!title) return null;

    const link = findFirstElement(heading.inner, (tag, attrs) => tag === 'a' && getAttribute(attrs, 'href'));
    const href = link ? getAttribute(link.attributes, 'href').trim() : '';
    if (!href || href.toLowerCase().startsWith('javascript:')) return null;

    const contentElement =
        findFirstElement(resultHtml, (tag, attrs) => hasClass(attrs, 'content') || hasClass(attrs, 'result-content')) ||
        findFirstElement(resultHtml, (tag) => tag === 'p');
    const extract = contentElement ? textContent(contentElement.inner) : '';

    const thumbnailElement = findFirstElement(resultHtml, (tag, attrs) => tag === 'img' && hasClass(attrs, 'thumbnail') && getAttribute(attrs, 'src'));
    const thumbnailSrc = thumbnailElement ? getAttribute(thumbnailElement.attributes, 'src') : null;
    const thumbnail = thumbnailSrc && !thumbnailSrc.startsWith('data:image/gif') ? resolveUrl(thumbnailSrc, baseUrl) : null;

    return {
        title,
        url: resolveUrl(href, baseUrl),
        extract,
        thumbnail,
        timestamp: Date.now()
    };
}

/**
 * Parse HTML search results from SearXNG
 * @param {string} html - HTML content from SearXNG
 * @param {string} [baseUrl] - URL the page was fetched from, used to resolve relative links
 * @returns {Array} Array of search results
 */
export function parseSearchResults(html, baseUrl) {
    const results = [];

    try {
        const cleanedHtml = html
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');

        for (const resultElement of findElements(cleanedHtml, (tag, attrs) => hasClass(attrs, 'result'))) {
            try {
                const result = parseResult(resultElement.inner, baseUrl);
                if (result) {
                    results.push(result);
                }
            } catch (error) {
                console.warn('Error parsing individual search result:', error);
            }
        }
    } catch (error) {
        console.error('Error parsing search results HTML:', error);
    }

    return results;
}
