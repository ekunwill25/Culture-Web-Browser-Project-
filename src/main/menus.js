'use strict';

const { Menu, clipboard } = require('electron');
const { isWebUrl } = require('../shared/address');

/** The app menu. It is also where every keyboard shortcut is defined. */
function buildAppMenu(actions) {
  const item = (label, accelerator, click, extra = {}) => ({ label, accelerator, click, ...extra });
  const hidden = { visible: false, acceleratorWorksWhenHidden: true };

  const numbered = Array.from({ length: 9 }, (_, index) =>
    item(`Tab ${index + 1}`, `CmdOrCtrl+${index + 1}`, () => actions.tabAt(index), hidden),
  );

  return Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        item('New tab', 'CmdOrCtrl+T', actions.newTab),
        item('Reopen closed tab', 'CmdOrCtrl+Shift+T', actions.reopenTab),
        item('Close tab', 'CmdOrCtrl+W', actions.closeTab),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        item('Address and search', 'CmdOrCtrl+L', actions.focusAddress),
        item('Find in page', 'CmdOrCtrl+F', actions.find),
        item('Show or hide sidebar', 'CmdOrCtrl+\\', actions.toggleSidebar),
        { type: 'separator' },
        item('Reload', 'CmdOrCtrl+R', actions.reload),
        item('Reload', 'F5', actions.reload, hidden),
        item('Reload without cache', 'CmdOrCtrl+Shift+R', actions.hardReload),
        { type: 'separator' },
        item('Zoom in', 'CmdOrCtrl+Plus', () => actions.zoom(0.5)),
        item('Zoom in', 'CmdOrCtrl+=', () => actions.zoom(0.5), hidden),
        item('Zoom out', 'CmdOrCtrl+-', () => actions.zoom(-0.5)),
        item('Actual size', 'CmdOrCtrl+0', () => actions.zoom(0)),
        { type: 'separator' },
        item('Inspect page', 'F12', actions.inspect),
      ],
    },
    {
      label: 'Go',
      submenu: [
        item('Back', process.platform === 'darwin' ? 'Cmd+[' : 'Alt+Left', actions.back),
        item('Forward', process.platform === 'darwin' ? 'Cmd+]' : 'Alt+Right', actions.forward),
        item('Next tab', 'Ctrl+Tab', () => actions.stepTab(1)),
        item('Previous tab', 'Ctrl+Shift+Tab', () => actions.stepTab(-1)),
        { type: 'separator' },
        item('Bookmark this page', 'CmdOrCtrl+D', actions.bookmark),
        item('History', process.platform === 'darwin' ? 'Cmd+Y' : 'Ctrl+H', actions.history),
        ...numbered,
      ],
    },
  ]);
}

/** The right-click menu on a web page. */
function attachPageMenu(contents, { openTab, getWindow }) {
  contents.on('context-menu', (_event, info) => {
    const { navigationHistory } = contents;
    const groups = [];

    if (isWebUrl(info.linkURL)) {
      groups.push([
        { label: 'Open link in new tab', click: () => openTab(info.linkURL) },
        { label: 'Copy link', click: () => clipboard.writeText(info.linkURL) },
      ]);
    }
    if (info.mediaType === 'image' && isWebUrl(info.srcURL)) {
      groups.push([
        { label: 'Open image in new tab', click: () => openTab(info.srcURL) },
        { label: 'Save image as…', click: () => contents.downloadURL(info.srcURL) },
      ]);
    }
    if (info.isEditable) {
      groups.push([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]);
    } else if (info.selectionText.trim()) {
      groups.push([{ role: 'copy' }]);
    }
    if (!groups.length) {
      groups.push([
        { label: 'Back', enabled: navigationHistory.canGoBack(), click: () => navigationHistory.goBack() },
        { label: 'Forward', enabled: navigationHistory.canGoForward(), click: () => navigationHistory.goForward() },
        { label: 'Reload', click: () => contents.reload() },
      ]);
    }
    groups.push([{ label: 'Inspect', click: () => contents.inspectElement(info.x, info.y) }]);

    const template = groups.flatMap((group, index) =>
      index ? [{ type: 'separator' }, ...group] : group,
    );
    Menu.buildFromTemplate(template).popup({ window: getWindow() });
  });
}

module.exports = { buildAppMenu, attachPageMenu };
