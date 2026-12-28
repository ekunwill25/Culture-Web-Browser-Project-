'use strict';

// Starts the real browser, opens a page from a small local server and checks
// that tabs work and that web pages are isolated. Run with: npm run smoke
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

// Use an empty profile, so your own bookmarks and history are never touched.
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kade-smoke-')));
require('../src/main/main.js');

const PAGE = `<!doctype html><title>loading</title><script>
  const leaked = typeof require !== 'undefined' || typeof process !== 'undefined' || 'browser' in window;
  document.title = leaked ? 'LEAKED' : 'isolated';
</script><h1>Hello</h1>`;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, check) {
  for (const deadline = Date.now() + 30_000; Date.now() < deadline; await pause(100)) {
    const value = await check().catch(() => null);
    if (value) return value;
  }
  throw new Error(`Waited too long for: ${what}`);
}

async function run() {
  await app.whenReady();
  const server = http.createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;

  const window = await until('the window', async () => BrowserWindow.getAllWindows()[0]);
  const ui = (code) => window.webContents.executeJavaScript(`browser.${code}`);
  const activeTab = async () => {
    const state = await ui('getState()');
    return state.tabs.find((tab) => tab.id === state.activeId);
  };

  await until('the interface', () => ui('getState()'));
  await ui(`go(${JSON.stringify(url)})`);
  const tab = await until('the page title', async () => {
    const current = await activeTab();
    return !current.loading && ['isolated', 'LEAKED'].includes(current.title) && current;
  });
  assert.equal(tab.title, 'isolated', 'a web page can reach browser internals');
  assert.equal(tab.url, url);

  // The size arrives separately from the page, so wait for it on slow machines.
  await until('a page area larger than 200x200', async () => {
    const { width, height } = window.contentView.children[0].getBounds();
    return width > 200 && height > 200;
  });

  await ui('newTab()');
  assert.equal((await ui('getState()')).tabs.length, 2);
  await ui(`closeTab(${(await activeTab()).id})`);
  assert.equal((await activeTab()).url, url);
  server.close();
}

run().then(
  () => {
    console.log('Smoke test passed');
    app.exit(0);
  },
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
