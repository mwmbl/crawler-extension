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
