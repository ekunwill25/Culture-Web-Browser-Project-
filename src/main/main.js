'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, Menu, WebContentsView } = require('electron');
const config = require('../config');
const { parseAddress, isWebUrl } = require('../shared/address');
const { suggest } = require('../shared/suggest');
const { JsonFile, History, Bookmarks } = require('./storage');
const { TabManager } = require('./tab-manager');
const { createWebSession, Downloads } = require('./web-session');
const { buildAppMenu, attachPageMenu } = require('./menus');

app.setName(config.name);
// Sites look for a normal Chrome here; "Electron" makes some of them refuse to load.
app.userAgentFallback = app.userAgentFallback
  .split(' ')
  .filter((part) => !/^(Electron|Kade|kade-browser)\//i.test(part))
  .join(' ');

let window = null;

function start() {
  const file = (name, fallback) => new JsonFile(path.join(app.getPath('userData'), name), fallback);
  const stores = {
    history: file('history.json', []),
    bookmarks: file('bookmarks.json', []),
    session: file('tabs.json', {}),
  };
  const history = new History(stores.history, config.maxHistory);
  const bookmarks = new Bookmarks(stores.bookmarks);

  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 420,
    title: config.name,
    backgroundColor: '#17463f',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/ui.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const ui = window.webContents;
  const getWindow = () => window;

  // Our interface is one local page. It must never turn into a web page.
  ui.on('will-navigate', (event) => event.preventDefault());
  ui.setWindowOpenHandler(() => ({ action: 'deny' }));

  const webSession = createWebSession(getWindow);

  const tabs = new TabManager({
    maxClosed: config.maxClosedTabs,
    createView: () => {
      // No preload: web pages get no bridge to this process at all.
      const view = new WebContentsView({
        webPreferences: {
          session: webSession,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      attachPageMenu(view.webContents, {
        getWindow,
        openTab: (url) => tabs.open({ url, activate: false, after: tabs.activeId }),
      });
      return view;
    },
    attachView: (view) => window.contentView.addChildView(view),
    detachView: (view) => window.contentView.removeChildView(view),
  });

  // --- state to the interface -------------------------------------------------

  const snapshot = () => ({
    ...tabs.snapshot(),
    bookmarks: bookmarks.entries,
    recent: history.entries.slice(0, 8),
    downloads: downloads.snapshot(),
    name: config.name,
    searchName: config.searchName,
  });

  let queued = false;
  const publish = () => {
    if (queued) return;
    queued = true;
    // Pages fire bursts of events; one update per frame or so is plenty.
    setTimeout(() => {
      queued = false;
      if (!ui.isDestroyed()) ui.send('state', snapshot());
    }, 16);
  };
  const command = (name) => {
    ui.focus();
    // Commands act on the current tab, so the interface has to know it first.
    ui.send('state', snapshot());
    ui.send('command', name);
  };

  const downloads = new Downloads(webSession, publish);

  tabs.on('change', () => {
    stores.session.data = tabs.session();
    stores.session.changed();
    const title = tabs.active?.title;
    window.setTitle(title ? `${title} - ${config.name}` : config.name);
    publish();
  });
  tabs.on('visit', (url, title) => history.add(url, title));
  tabs.on('title', (url, title) => history.setTitle(url, title));
  tabs.on('found', ({ activeMatchOrdinal, matches }) => {
    ui.send('found', { current: activeMatchOrdinal, total: matches });
  });

  // --- size of the page area --------------------------------------------------

  let pageArea = { x: 0, y: 0, width: 0, height: 0 };
  let fullscreen = false;
  const placePage = () => {
    const [width, height] = window.getContentSize();
    tabs.setBounds(fullscreen ? { x: 0, y: 0, width, height } : pageArea);
  };
  tabs.on('fullscreen', (on) => {
    fullscreen = on;
    window.setFullScreen(on);
    placePage();
  });
  window.on('resize', placePage);

  // --- actions ----------------------------------------------------------------

  const newTab = () => {
    tabs.open();
    command('focus-address');
  };
  const showHistory = () => {
    const existing = tabs.tabs.find((tab) => tab.kind === 'history');
    if (existing) tabs.activate(existing.id);
    else tabs.open({ kind: 'history', title: 'History', after: tabs.activeId });
    ui.focus();
  };
  const toggleBookmark = () => {
    const tab = tabs.active;
    if (tab?.kind !== 'web') return;
    bookmarks.toggle(tab.url, tab.title);
    publish();
  };

  Menu.setApplicationMenu(
    buildAppMenu({
      newTab,
      history: showHistory,
      bookmark: toggleBookmark,
      reopenTab: () => tabs.reopenClosed(),
      closeTab: () => tabs.close(tabs.activeId),
      tabAt: (index) => {
        const tab = index === 8 ? tabs.tabs.at(-1) : tabs.tabs[index]; // 9 is "last tab"
        if (tab) tabs.activate(tab.id);
      },
      stepTab: (offset) => tabs.step(offset),
      focusAddress: () => command('focus-address'),
      find: () => tabs.active?.kind === 'web' && command('find'),
      toggleSidebar: () => command('toggle-sidebar'),
      reload: () => tabs.reload(tabs.activeId),
      hardReload: () => tabs.reload(tabs.activeId, { ignoreCache: true }),
      back: () => tabs.back(tabs.activeId),
      forward: () => tabs.forward(tabs.activeId),
      zoom: (change) => tabs.zoom(change),
      inspect: () => tabs.active?.view?.webContents.toggleDevTools(),
    }),
  );

  // --- requests from the interface --------------------------------------------

  const handlers = {
    state: () => snapshot(),
    'tab:new': () => newTab(),
    'tab:open': (url) => isWebUrl(url) && void tabs.open({ url, after: tabs.activeId }),
    'tab:close': (id) => tabs.close(id),
    'tab:activate': (id) => tabs.activate(id),
    'page:go': (text, forceSearch) => {
      const target = forceSearch
        ? { url: config.searchUrl + encodeURIComponent(String(text)) }
        : parseAddress(text, config.searchUrl);
      if (!target) return;
      tabs.navigate(tabs.activeId, target.url);
      tabs.active.view?.webContents.focus();
    },
    'page:back': () => tabs.back(tabs.activeId),
    'page:forward': () => tabs.forward(tabs.activeId),
    'page:reload': () => tabs.reload(tabs.activeId),
    'page:stop': () => tabs.stop(tabs.activeId),
    'page:focus': () => tabs.active?.view?.webContents.focus(),
    'page:area': ({ x, y, width, height }) => {
      pageArea = {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.max(0, Math.round(width)),
        height: Math.max(0, Math.round(height)),
      };
      placePage();
    },
    'page:find': (text, options) => tabs.find(String(text), options),
    'page:stop-find': () => tabs.stopFind(),
    'bookmark:toggle': () => toggleBookmark(),
    'address:suggest': (text) => {
      const query = String(text);
      return {
        target: parseAddress(query, config.searchUrl),
        rows: suggest(query, {
          tabs: tabs.snapshot().tabs.filter((tab) => tab.kind === 'web' && tab.id !== tabs.activeId),
          bookmarks: bookmarks.entries,
          history: history.entries,
        }),
      };
    },
    'history:show': () => showHistory(),
    'history:list': (text) => {
      const query = String(text ?? '').toLowerCase();
      return history.entries
        .filter(({ url, title }) => `${title} ${url}`.toLowerCase().includes(query))
        .slice(0, 300);
    },
    'history:remove': (url) => {
      history.remove(url);
      publish();
    },
    'history:clear': () => {
      history.clear();
      publish();
    },
    'download:show': (id) => downloads.show(id),
    'download:cancel': (id) => downloads.cancel(id),
  };
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== ui || event.senderFrame !== ui.mainFrame) {
        throw new Error('Request refused: not from the browser interface');
      }
      return handler(...args);
    });
  }

  // --- start and stop ---------------------------------------------------------

  tabs.restore(stores.session.data);
  window.loadFile(path.join(__dirname, '../ui/index.html'));

  window.on('close', () => {
    // Save what is open now, before the tabs are torn down.
    tabs.removeAllListeners('change');
    stores.session.data = tabs.session();
    for (const store of Object.values(stores)) store.flush();
  });
  window.on('closed', () => {
    window = null;
    app.quit();
  });
}

// Two copies would overwrite each other's files, so a second start shows the first.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(start);
} else {
  app.quit();
}
