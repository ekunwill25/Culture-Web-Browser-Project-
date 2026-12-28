'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const listen = (channel) => (callback) => ipcRenderer.on(channel, (_event, value) => callback(value));

// The only doorway between our interface and the main process.
contextBridge.exposeInMainWorld('browser', {
  getState: call('state'),
  onState: listen('state'),
  onCommand: listen('command'),
  onFound: listen('found'),

  newTab: call('tab:new'),
  openTab: call('tab:open'),
  closeTab: call('tab:close'),
  activateTab: call('tab:activate'),

  go: call('page:go'),
  back: call('page:back'),
  forward: call('page:forward'),
  reload: call('page:reload'),
  stop: call('page:stop'),
  focusPage: call('page:focus'),
  setPageArea: call('page:area'),
  find: call('page:find'),
  stopFind: call('page:stop-find'),

  toggleBookmark: call('bookmark:toggle'),
  suggest: call('address:suggest'),
  showHistory: call('history:show'),
  listHistory: call('history:list'),
  removeHistory: call('history:remove'),
  clearHistory: call('history:clear'),
  showDownload: call('download:show'),
  cancelDownload: call('download:cancel'),
});
