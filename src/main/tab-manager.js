'use strict';

const { EventEmitter } = require('node:events');
const { isWebUrl } = require('../shared/address');

const ABORTED = -3; // Chromium's code for "stopped on purpose" (Stop button, download, new address)
const POPUP_GAP_MS = 500;

/**
 * Owns every tab. A tab is plain data plus, once it has been opened, a native
 * view that shows the web page. It never imports Electron: the caller passes
 * createView/attachView/detachView, so it can be tested with plain Node.
 *
 * Events: 'change' (state changed), 'visit' (url, title), 'title' (url, title),
 * 'fullscreen' (boolean), 'found' (find-in-page result).
 */
class TabManager extends EventEmitter {
  constructor({ createView, attachView, detachView, maxClosed = 20 }) {
    super();
    Object.assign(this, { createView, attachView, detachView, maxClosed });
    this.tabs = [];
    this.activeId = null;
    this.closed = [];
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
    this.nextId = 1;
  }

  get active() {
    return this.get(this.activeId);
  }

  get(id) {
    return this.tabs.find((tab) => tab.id === id);
  }

  /** kind is 'start' or 'history' (drawn by our own interface) or 'web'. */
  open({ url = '', title = '', kind = url ? 'web' : 'start', activate = true, after = null } = {}) {
    const tab = {
      id: this.nextId++,
      kind,
      url,
      title,
      favicon: '',
      loading: false,
      error: null,
      view: null,
      lastPopup: 0,
    };
    const index = this.tabs.findIndex((item) => item.id === after);
    this.tabs.splice(index >= 0 ? index + 1 : this.tabs.length, 0, tab);
    if (activate) this.activate(tab.id);
    else this.emit('change');
    return tab;
  }

  activate(id) {
    const tab = this.get(id);
    if (!tab) return;
    if (this.active && this.active.id !== id) this.stopFind();
    this.activeId = id;
    // Restored and background tabs only load once you look at them.
    if (tab.kind === 'web' && !tab.view) this.#load(tab, tab.url);
    this.layout();
    this.emit('change');
  }

  /** Move to the next (+1) or previous (-1) tab, wrapping around. */
  step(offset) {
    const index = this.tabs.findIndex((tab) => tab.id === this.activeId);
    const next = this.tabs[(index + offset + this.tabs.length) % this.tabs.length];
    if (next) this.activate(next.id);
  }

  navigate(id, url) {
    const tab = this.get(id);
    if (!tab || !isWebUrl(url)) return;
    this.#load(tab, url);
    this.layout();
    this.emit('change');
  }

  close(id) {
    const index = this.tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const [tab] = this.tabs.splice(index, 1);
    if (tab.kind === 'web') {
      this.closed.push({ url: tab.url, title: tab.title });
      if (this.closed.length > this.maxClosed) this.closed.shift();
    }
    this.#dropView(tab);

    if (!this.tabs.length) {
      this.open();
    } else if (this.activeId === id) {
      this.activate(this.tabs[Math.min(index, this.tabs.length - 1)].id);
    } else {
      this.emit('change');
    }
  }

  reopenClosed() {
    const last = this.closed.pop();
    if (last) this.open(last);
  }

  back(id) {
    const history = this.get(id)?.view?.webContents.navigationHistory;
    if (history?.canGoBack()) history.goBack();
  }

  forward(id) {
    const history = this.get(id)?.view?.webContents.navigationHistory;
    if (history?.canGoForward()) history.goForward();
  }

  reload(id, { ignoreCache = false } = {}) {
    const tab = this.get(id);
    if (tab?.kind !== 'web') return;
    if (tab.error || !tab.view) this.navigate(id, tab.url);
    else if (ignoreCache) tab.view.webContents.reloadIgnoringCache();
    else tab.view.webContents.reload();
  }

  stop(id) {
    this.get(id)?.view?.webContents.stop();
  }

  /** Change zoom by a step, or pass 0 to reset it. */
  zoom(change) {
    const contents = this.active?.view?.webContents;
    if (contents) contents.setZoomLevel(change === 0 ? 0 : contents.getZoomLevel() + change);
  }

  find(text, { forward = true, next = false } = {}) {
    const contents = this.active?.view?.webContents;
    if (!contents) return;
    if (!text) this.stopFind();
    // Electron's findNext means "start a new search", not "go to the next match".
    else contents.findInPage(text, { forward, findNext: !next });
  }

  stopFind() {
    this.active?.view?.webContents.stopFindInPage('clearSelection');
  }

  setBounds(bounds) {
    this.bounds = bounds;
    this.layout();
  }

  /** Show only the active page, and only when there is a page to show. */
  layout() {
    for (const tab of this.tabs) {
      if (!tab.view) continue;
      const visible = tab.id === this.activeId && tab.kind === 'web' && !tab.error;
      if (visible) tab.view.setBounds(this.bounds);
      tab.view.setVisible(visible);
    }
  }

  /** What the interface needs to draw. Contains no native objects. */
  snapshot() {
    return {
      activeId: this.activeId,
      tabs: this.tabs.map((tab) => {
        const history = tab.view?.webContents.navigationHistory;
        return {
          id: tab.id,
          kind: tab.kind,
          url: tab.url,
          title: tab.title,
          favicon: tab.favicon,
          loading: tab.loading,
          error: tab.error,
          canGoBack: Boolean(history?.canGoBack()),
          canGoForward: Boolean(history?.canGoForward()),
        };
      }),
    };
  }

  /** What is saved between runs. */
  session() {
    const tabs = this.tabs.filter((tab) => tab.kind === 'web');
    return {
      tabs: tabs.map(({ url, title }) => ({ url, title })),
      active: Math.max(0, tabs.findIndex((tab) => tab.id === this.activeId)),
    };
  }

  restore({ tabs = [], active = 0 } = {}) {
    const usable = tabs.filter((tab) => isWebUrl(tab?.url));
    for (const { url, title } of usable) this.open({ url, title, activate: false });
    if (usable.length) this.activate((this.tabs[active] ?? this.tabs[0]).id);
    else this.open();
  }

  #load(tab, url) {
    Object.assign(tab, { kind: 'web', url, error: null, loading: true });
    if (!tab.view) {
      tab.view = this.createView();
      this.#listen(tab, tab.view.webContents);
      this.attachView(tab.view);
    }
    // Failures arrive through did-fail-load, so the promise has nothing to add.
    tab.view.webContents.loadURL(url).catch(() => {});
  }

  #dropView(tab) {
    if (!tab.view) return;
    const { view } = tab;
    tab.view = null;
    this.detachView(view);
    view.webContents.removeAllListeners();
    view.webContents.close();
  }

  #listen(tab, contents) {
    const update = (changes) => {
      Object.assign(tab, changes);
      this.emit('change');
    };

    contents.on('did-start-loading', () => update({ loading: true }));
    contents.on('did-stop-loading', () => update({ loading: false }));

    contents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument || !tab.error) return;
      update({ error: null });
      this.layout();
    });

    contents.on('did-navigate', (_event, url) => {
      update({ url, title: '', favicon: '', error: null });
      this.layout();
      if (isWebUrl(url)) this.emit('visit', url, '');
    });

    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      update({ url });
      if (isWebUrl(url)) this.emit('visit', url, tab.title);
    });

    contents.on('page-title-updated', (_event, title) => {
      if (tab.error) return;
      update({ title });
      this.emit('title', tab.url, title);
    });

    contents.on('page-favicon-updated', (_event, icons) => {
      update({ favicon: icons.find((icon) => /^(https?|data):/.test(icon)) ?? '' });
    });

    contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame) return;
      if (code === ABORTED) {
        // Nothing replaced the page, so stop claiming that we are somewhere else.
        const current = contents.getURL();
        if (isWebUrl(current)) update({ url: current });
        else if (!contents.isLoading()) update({ kind: 'start', url: '', title: '', loading: false });
        this.layout();
        return;
      }
      update({ url: url || tab.url, title: '', favicon: '', loading: false, error: { code, description } });
      this.layout();
    });

    contents.on('render-process-gone', (_event, details) => {
      if (details.reason === 'clean-exit') return;
      update({ loading: false, error: { code: 0, description: 'PAGE_CRASHED' } });
      this.layout();
    });

    contents.on('found-in-page', (_event, result) => this.emit('found', result));
    contents.on('enter-html-full-screen', () => this.emit('fullscreen', true));
    contents.on('leave-html-full-screen', () => this.emit('fullscreen', false));

    // Pages never get a window of their own: a new window becomes a tab.
    contents.setWindowOpenHandler(({ url, disposition }) => {
      const background = disposition === 'background-tab';
      const now = Date.now();
      const flooding = !background && now - tab.lastPopup < POPUP_GAP_MS;
      if (isWebUrl(url) && !flooding) {
        if (!background) tab.lastPopup = now;
        this.open({ url, activate: !background, after: tab.id });
      }
      return { action: 'deny' };
    });
  }
}

module.exports = { TabManager };
