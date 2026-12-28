'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { JsonFile, History, Bookmarks } = require('../src/main/storage');

function tempFile(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kade-'));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  return path.join(folder, 'data.json');
}

test('history keeps one entry per address, newest first, up to a limit', (t) => {
  const file = tempFile(t);
  const store = new JsonFile(file, []);
  const history = new History(store, 2);
  history.add('https://a.test/', 'A', 1);
  history.add('https://b.test/', 'B', 2);
  history.add('https://a.test/', '', 3);
  assert.deepEqual(history.entries[0], { url: 'https://a.test/', title: 'A', visits: 2, last: 3 });
  history.add('https://c.test/', 'C', 4);
  assert.deepEqual(history.entries.map((entry) => entry.title), ['C', 'A']);

  store.flush();
  assert.deepEqual(new JsonFile(file, []).data, history.entries);
  history.clear();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

test('bookmarks switch on and off', (t) => {
  const store = new JsonFile(tempFile(t), []);
  const bookmarks = new Bookmarks(store);
  bookmarks.toggle('https://a.test/', '');
  assert.deepEqual(bookmarks.entries, [{ url: 'https://a.test/', title: 'https://a.test/' }]);
  bookmarks.toggle('https://a.test/');
  assert.equal(bookmarks.has('https://a.test/'), false);
  store.flush();
});

test('a damaged file is set aside, not lost', (t) => {
  const file = tempFile(t);
  fs.writeFileSync(file, '[{"url": "https://a.te');
  assert.deepEqual(new JsonFile(file, []).data, []);
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), '[{"url": "https://a.te');
});
