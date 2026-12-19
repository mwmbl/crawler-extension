/**
 * Parser for SearXNG HTML result pages.
 *
 * Service workers have no DOM (no DOMParser/document), so pages are parsed with
 * linkedom, a lightweight spec-compliant DOM built on htmlparser2. It targets every
 * element with class "result", its first <h3> (or .result-title) for the title and
 * link, and its .content / .result-content (falling back to the first <p>) for the
 * extract.
 */

import { DOMParser } from 'linkedom';

function text(element) {
    return element ? element.textContent.replace(/\s+/g, ' ').trim() : '';
}

function resolveUrl(url, baseUrl) {
    try {
        return baseUrl ? new URL(url, baseUrl).href : new URL(url).href;
    } catch {
        return url;
    }
}

function parseResult(resultElement, baseUrl) {
    const heading = resultElement.querySelector('h3, .result-title');
    const title = text(heading);
    if (!title) return null;

    const href = heading.querySelector('a[href]')?.getAttribute('href').trim() ?? '';
    if (!href || href.toLowerCase().startsWith('javascript:')) return null;

    const contentElement =
        resultElement.querySelector('.content, .result-content') ||
        resultElement.querySelector('p');

    const thumbnailSrc = resultElement.querySelector('img.thumbnail[src]')?.getAttribute('src');
    const thumbnail = thumbnailSrc && !thumbnailSrc.startsWith('data:image/gif') ? resolveUrl(thumbnailSrc, baseUrl) : null;

    return {
        title,
        url: resolveUrl(href, baseUrl),
        extract: text(contentElement),
        thumbnail,
        timestamp: Date.now()
    };
}

// Pages that bot-protection proxies serve instead of results. A browser solves
// them with JavaScript (proof of work, captcha); a background crawler can't.
const BOT_WALLS = [
    { name: 'Anubis', test: ({ html }) => /id="anubis_challenge"|within\.website\/x\/cmd\/anubis/.test(html) },
    { name: 'go-away', test: ({ html, status }) => status === 418 || /git\/go-away\b/.test(html) },
    { name: 'SearXNG captcha', test: ({ html, url }) => /\/portico\b|[?&]captcha_policy=/.test(url) || /captcha_policy=/.test(html) },
    { name: 'Cloudflare', test: ({ html }) => /challenges\.cloudflare\.com|cf-chl-|_cf_chl_opt/.test(html) },
    { name: 'browser verification', test: ({ html }) => /browser verification required/i.test(html) },
];

/**
 * Name of the anti-bot check that answered instead of SearXNG, or null.
 * @param {{html?: string, status?: number, url?: string}} response
 */
export function detectBotWall({ html = '', status = 200, url = '' }) {
    return BOT_WALLS.find(wall => wall.test({ html, status, url }))?.name ?? null;
}

/**
 * Whether the page is a SearXNG results page (possibly with zero results), as
 * opposed to an error, challenge or decoy page.
 */
export function isSearxngResultsPage(html) {
    return /id="(urls|results)"/.test(html) || /class="[^"]*\bresult\b/.test(html);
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
        const document = new DOMParser().parseFromString(html, 'text/html');

        for (const resultElement of document.querySelectorAll('.result')) {
            try {
                const result = parseResult(resultElement, baseUrl);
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
