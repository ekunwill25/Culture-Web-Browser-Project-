'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAddress } = require('../src/shared/address');
const { suggest } = require('../src/shared/suggest');

const SEARCH = 'https://search.test/?q=';
const go = (text) => parseAddress(text, SEARCH);

test('addresses are opened', () => {
  const cases = {
    'example.com': 'https://example.com/',
    ' example.com/a?b=c ': 'https://example.com/a?b=c',
    'example.com:8080/x': 'https://example.com:8080/x',
    'http://example.com': 'http://example.com/',
    'HTTPS://Example.com': 'https://example.com/',
    localhost: 'http://localhost/',
    'localhost:3000/app': 'http://localhost:3000/app',
    '192.168.1.1': 'http://192.168.1.1/',
    '[::1]:8080': 'http://[::1]:8080/',
    'münchen.de': 'https://xn--mnchen-3ya.de/',
  };
  for (const [text, url] of Object.entries(cases)) {
    assert.deepEqual(go(text), { kind: 'url', url }, text);
  }
});

test('everything else is searched', () => {
  for (const text of ['weather', 'what is example.com', '3.14', 'me@example.com', 'https://', '999.999.999.999', 'a..b']) {
    assert.deepEqual(go(text), { kind: 'search', url: SEARCH + encodeURIComponent(text) }, text);
  }
});

test('risky schemes are never opened', () => {
  for (const text of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'mailto:a', 'chrome://gpu']) {
    assert.equal(go(text).kind, 'search', text);
  }
});

test('empty input means nothing', () => {
  assert.equal(go('   '), null);
  assert.equal(go(undefined), null);
});

test('an open tab replaces the same page from bookmarks and history', () => {
  const page = { url: 'https://news.test/', title: 'News' };
  const rows = suggest('news', {
    tabs: [{ ...page, id: 7 }],
    bookmarks: [page],
    history: [{ ...page, visits: 20, last: 1000 }],
  }, 8, 1000);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'tab');
  assert.equal(rows[0].id, 7);
});

test('every word must match, and frequent pages rank higher', () => {
  const history = [
    { url: 'https://a.test/', title: 'Dutch grammar', visits: 1 },
    { url: 'https://b.test/', title: 'Dutch grammar', visits: 9 },
    { url: 'https://c.test/', title: 'Dutch food', visits: 20 },
  ];
  assert.deepEqual(suggest('dutch gram', { history }).map((row) => row.url), ['https://b.test/', 'https://a.test/']);
  assert.deepEqual(suggest('  ', { history }), []);
});
