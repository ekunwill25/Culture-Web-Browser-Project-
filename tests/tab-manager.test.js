'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { TabManager } = require('../src/main/tab-manager');

/** Stands in for Electron's webContents, just enough for the tab logic. */
class FakeContents extends EventEmitter {
  loaded = [];
  current = '';
  closed = false;
  navigationHistory = { canGoBack: () => false, canGoForward: () => false };
  loadURL(url) {
    this.loaded.push(url);
    return Promise.resolve();
  }
  getURL() {
    return this.current;
  }
  isLoading() {
    return false;
  }
  stopFindInPage() {}
  setWindowOpenHandler(handler) {
    this.openWindow = handler;
  }
  close() {
    this.closed = true;
  }
  arrive(url) {
    this.current = url;
    this.emit('did-navigate', {}, url);
  }
}

function setup() {
  const attached = new Set();
  const tabs = new TabManager({
    createView: () => ({
      webContents: new FakeContents(),
      visible: null,
      setVisible(value) {
        this.visible = value;
      },
      setBounds(value) {
        this.bounds = value;
      },
    }),
    attachView: (view) => attached.add(view),
    detachView: (view) => attached.delete(view),
  });
  return { tabs, attached };
}

test('only the active page is visible', () => {
  const { tabs } = setup();
  const a = tabs.open({ url: 'https://a.test/' });
  const b = tabs.open({ url: 'https://b.test/' });
  assert.equal(a.view.visible, false);
  assert.equal(b.view.visible, true);
  tabs.step(1); // wraps around
  assert.equal(tabs.activeId, a.id);
  assert.equal(a.view.visible, true);
});

test('closing a tab frees its page and picks a neighbour', () => {
  const { tabs, attached } = setup();
  const a = tabs.open({ url: 'https://a.test/' });
  const b = tabs.open({ url: 'https://b.test/' });
  const contents = b.view.webContents;
  tabs.close(b.id);
  assert.equal(contents.closed, true);
  assert.equal(attached.size, 1);
  assert.equal(tabs.activeId, a.id);
  tabs.close(a.id);
  assert.equal(tabs.active.kind, 'start'); // never zero tabs
  tabs.reopenClosed();
  assert.equal(tabs.active.url, 'https://a.test/');
});

test('restored tabs load only when they are opened', () => {
  const { tabs } = setup();
  tabs.restore({
    tabs: [{ url: 'https://a.test/' }, { url: 'file:///etc/passwd' }, { url: 'https://b.test/' }],
    active: 1,
  });
  assert.deepEqual(tabs.tabs.map((tab) => tab.url), ['https://a.test/', 'https://b.test/']);
  assert.equal(tabs.tabs[0].view, null);
  assert.ok(tabs.tabs[1].view);
  assert.deepEqual(tabs.session().active, 1);
});

test('damaged session data still gives a usable tab', () => {
  const { tabs } = setup();
  tabs.restore({ tabs: [null, {}], active: 5 });
  assert.equal(tabs.tabs.length, 1);
  assert.equal(tabs.active.kind, 'start');
});

test('a failed page is hidden, and a new attempt clears the error', () => {
  const { tabs } = setup();
  const tab = tabs.open({ url: 'https://nope.test/', title: 'Old page' });
  tab.view.webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://nope.test/', true);
  assert.equal(tab.error.code, -105);
  assert.equal(tab.title, '');
  assert.equal(tab.view.visible, false);
  tabs.reload(tab.id);
  assert.equal(tab.error, null);
  assert.equal(tab.view.visible, true);
});

test('a broken frame inside a page is not a page error', () => {
  const { tabs } = setup();
  const tab = tabs.open({ url: 'https://a.test/' });
  tab.view.webContents.emit('did-fail-load', {}, -105, 'ERR', 'https://ad.test/', false);
  assert.equal(tab.error, null);
});

test('a cancelled navigation goes back to showing the real address', () => {
  const { tabs } = setup();
  const tab = tabs.open({ url: 'https://a.test/' });
  tab.view.webContents.arrive('https://a.test/');
  tabs.navigate(tab.id, 'https://bank.test/');
  tab.view.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://bank.test/', true);
  assert.equal(tab.url, 'https://a.test/');
});

test('new windows become tabs, and pop-up floods are stopped', () => {
  const { tabs } = setup();
  const tab = tabs.open({ url: 'https://a.test/' });
  const { openWindow } = tab.view.webContents;
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(openWindow({ url: 'https://ad.test/', disposition: 'new-window' }), { action: 'deny' });
  }
  assert.equal(tabs.tabs.length, 2);
  openWindow({ url: 'file:///etc/passwd', disposition: 'background-tab' });
  assert.equal(tabs.tabs.length, 2);
  openWindow({ url: 'https://b.test/', disposition: 'background-tab' });
  assert.equal(tabs.tabs.length, 3);
});

test('only web addresses can be navigated to', () => {
  const { tabs } = setup();
  const tab = tabs.open();
  tabs.navigate(tab.id, 'file:///etc/passwd');
  assert.equal(tab.view, null);
});
