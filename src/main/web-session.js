'use strict';

const { dialog, session, shell } = require('electron');

// Harmless and expected: a video going full screen, a "copy" button.
const ALWAYS_ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write']);

const QUESTIONS = {
  media: 'use your camera or microphone',
  geolocation: 'know your location',
  notifications: 'show notifications',
  'display-capture': 'see your screen',
};

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** The session web pages run in, kept apart from the one our own interface uses. */
function createWebSession(getWindow) {
  const web = session.fromPartition('persist:web');
  const answers = new Map(); // forgotten when the app closes

  const ask = async (message, detail) => {
    const { response } = await dialog.showMessageBox(getWindow(), {
      type: 'question',
      message,
      detail,
      buttons: ['Block', 'Allow'],
      defaultId: 0,
      cancelId: 0,
    });
    return response === 1;
  };

  web.setPermissionRequestHandler(async (_contents, permission, callback, details) => {
    if (ALWAYS_ALLOWED.has(permission)) return callback(true);

    const origin = originOf(details.requestingUrl);

    // mailto:, zoommtg: and similar links that want to start another program.
    if (permission === 'openExternal') {
      const target = details.externalURL ?? '';
      const allowed = await ask(`Let ${origin || 'this page'} open another app?`, target.slice(0, 300));
      callback(false); // we open it ourselves, once, instead of granting the page anything
      if (allowed) shell.openExternal(target).catch(() => {});
      return;
    }

    if (!QUESTIONS[permission] || !origin) return callback(false);

    const key = `${origin} ${permission} ${(details.mediaTypes ?? []).join()}`;
    if (!answers.has(key)) {
      // Store the promise, so that a page asking twice shows one question.
      answers.set(key, ask(`Allow ${origin} to ${QUESTIONS[permission]}?`, 'Your answer lasts until you close the browser.'));
    }
    callback(await answers.get(key));
  });

  // Everything not covered above is off. Pages still get to ask through the handler.
  web.setPermissionCheckHandler((_contents, permission) => ALWAYS_ALLOWED.has(permission));

  return web;
}

/** Tracks downloads for the interface. Files are never opened automatically. */
class Downloads {
  constructor(web, onChange) {
    this.items = [];
    this.nextId = 1;
    web.on('will-download', (_event, item) => {
      // Electron shows a "Save as" dialog, so nothing lands on disk unasked.
      const entry = { id: this.nextId++, name: item.getFilename(), state: 'progressing', item };
      this.items.unshift(entry);
      item.on('updated', (_e, state) => {
        entry.state = state;
        onChange();
      });
      item.once('done', (_e, state) => {
        entry.state = state;
        entry.path = item.getSavePath();
        entry.received = item.getReceivedBytes();
        entry.item = null;
        if (entry.path) entry.name = entry.path.split(/[\\/]/).at(-1);
        if (state === 'cancelled') this.items = this.items.filter((other) => other !== entry);
        onChange();
      });
      onChange();
    });
  }

  snapshot() {
    return this.items.slice(0, 5).map(({ id, name, state, item, received }) => ({
      id,
      name,
      state,
      received: item ? item.getReceivedBytes() : received,
      total: item ? item.getTotalBytes() : received,
    }));
  }

  show(id) {
    const entry = this.items.find((item) => item.id === id);
    if (entry?.state === 'completed') shell.showItemInFolder(entry.path);
  }

  cancel(id) {
    this.items.find((item) => item.id === id)?.item?.cancel();
  }
}

module.exports = { createWebSession, Downloads };
