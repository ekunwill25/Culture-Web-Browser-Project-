'use strict';

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;

function isWebUrl(value) {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Decide what typed text means.
 * Returns null for empty input, otherwise { kind: 'url' | 'search', url }.
 * Only http and https addresses are ever opened; anything else (file:,
 * javascript:, data:) becomes a search, so pasted text can't run code.
 */
function parseAddress(input, searchUrl) {
  const text = String(input ?? '').trim();
  if (!text) return null;

  const search = { kind: 'search', url: searchUrl + encodeURIComponent(text) };

  if (/^https?:\/\//i.test(text)) {
    return isWebUrl(text) ? { kind: 'url', url: new URL(text).href } : search;
  }
  if (/\s/.test(text) || text.includes('@')) return search;

  const authority = text.split(/[/?#]/)[0];
  const match = authority.match(/^(\[[0-9a-f:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/i);
  if (!match) return search;
  const host = match[1].toLowerCase();

  const isLocal =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    IPV4.test(host) ||
    host.startsWith('[');
  if (!isLocal) {
    // "example.com:8080" is a host with a port, but "mailto:x" is a scheme.
    if (HAS_SCHEME.test(text) && !match[2]) return search;
    const labels = host.split('.');
    const tld = labels.at(-1);
    const looksLikeDomain =
      labels.length > 1 &&
      labels.every(Boolean) &&
      /^(\p{L}{2,}|xn--[a-z0-9-]+)$/u.test(tld);
    if (!looksLikeDomain) return search;
  }

  const url = `${isLocal ? 'http' : 'https'}://${text}`;
  return isWebUrl(url) ? { kind: 'url', url: new URL(url).href } : search;
}

module.exports = { parseAddress, isWebUrl };
