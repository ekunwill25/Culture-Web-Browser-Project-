'use strict';

/* Page titles and addresses are untrusted. Everything here is written with
   textContent, never innerHTML, so a page title can't inject markup. */

const api = window.browser;
const $ = (id) => document.getElementById(id);

let state = { tabs: [], bookmarks: [], recent: [], downloads: [], activeId: null };
let results = [];
let selected = 0;
let typing = false;
let drawnPage = '';

const activeTab = () => state.tabs.find((tab) => tab.id === state.activeId);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function svgIcon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function hostOf(url) {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function siteIcon({ favicon = '', url = '', loading = false }) {
  if (loading) return el('span', { class: 'icon loading' });
  const icon = el('span', { class: 'icon', 'aria-hidden': 'true' }, (hostOf(url)[0] || '').toUpperCase());
  if (favicon) {
    const image = el('img', { src: favicon, alt: '', referrerpolicy: 'no-referrer' });
    image.addEventListener('error', () => image.remove());
    icon.append(image);
  }
  return icon;
}

const tabName = (tab) => tab.title || hostOf(tab.url) || 'New tab';

// ---- drawing ------------------------------------------------------------------

function draw() {
  const tab = activeTab();
  if (!tab) return;
  drawControls(tab);
  drawTabs();
  drawDownloads();
  drawPage(tab);
}

function drawControls(tab) {
  const isWeb = tab.kind === 'web';
  $('back').disabled = !tab.canGoBack;
  $('forward').disabled = !tab.canGoForward;
  $('reload').disabled = !isWeb;
  $('reload').setAttribute('aria-label', tab.loading ? 'Stop loading' : 'Reload');
  $('reload').querySelector('use').setAttribute('href', tab.loading ? '#i-close' : '#i-reload');

  const saved = isWeb && state.bookmarks.some((bookmark) => bookmark.url === tab.url);
  $('bookmark').disabled = !isWeb;
  $('bookmark').setAttribute('aria-pressed', String(saved));

  $('insecure').hidden = !(isWeb && tab.url.startsWith('http:'));
  if (!typing) showHost(tab);
}

/** At rest the field shows only the site, which is the part worth checking. */
function showHost(tab) {
  const address = $('address');
  address.value = tab.kind === 'web' ? hostOf(tab.url) : '';
  address.title = tab.url;
  // Show the end of a long name: "bank.com.evil.example" belongs to evil.example.
  address.scrollLeft = address.scrollWidth;
}

function drawTabs() {
  // Redrawing replaces the buttons, so give keyboard focus back afterwards.
  const focused = document.activeElement?.dataset?.focus;
  const rows = state.tabs.map((tab) => {
    const isActive = tab.id === state.activeId;
    const open = el(
      'button',
      { class: 'tab-open', title: tabName(tab), 'data-focus': `open-${tab.id}`, onclick: () => api.activateTab(tab.id) },
      siteIcon(tab),
      el('span', {}, tabName(tab)),
    );
    if (isActive) open.setAttribute('aria-current', 'page');
    const close = el(
      'button',
      { class: 'tab-close', 'aria-label': `Close ${tabName(tab)}`, 'data-focus': `close-${tab.id}`, onclick: () => api.closeTab(tab.id) },
      svgIcon('close'),
    );
    const row = el('li', { class: isActive ? 'tab active' : 'tab' }, open, close);
    row.addEventListener('auxclick', (event) => event.button === 1 && api.closeTab(tab.id));
    return row;
  });
  $('tabs').replaceChildren(...rows);
  if (focused) document.querySelector(`[data-focus="${focused}"]`)?.focus();
}

function formatBytes(bytes = 0) {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} kB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

function drawDownloads() {
  const rows = state.downloads.map((item) => {
    const running = item.state === 'progressing';
    const progress = item.total
      ? `${Math.round((item.received / item.total) * 100)}% of ${formatBytes(item.total)}`
      : formatBytes(item.received);
    const status = running ? progress : item.state === 'completed' ? formatBytes(item.received) : 'Download failed';
    const row = el(
      'div',
      { class: 'download' },
      el('span', { class: 'download-name', title: item.name }, item.name),
      el('small', {}, status),
    );
    if (running) row.append(el('button', { onclick: () => api.cancelDownload(item.id) }, 'Cancel'));
    if (item.state === 'completed') row.append(el('button', { onclick: () => api.showDownload(item.id) }, 'Show'));
    return row;
  });
  $('downloads').hidden = !rows.length;
  $('downloads').replaceChildren(...rows);
}

function linkRow(item, onRemove) {
  const row = el(
    'li',
    { class: 'row' },
    el(
      'button',
      { class: 'row-open', title: item.url, onclick: () => api.go(item.url) },
      siteIcon(item),
      el('span', { class: 'row-text' }, item.title || item.url),
      el('span', { class: 'row-host' }, hostOf(item.url)),
    ),
  );
  if (onRemove) {
    row.append(
      el('button', { class: 'row-remove', 'aria-label': `Remove ${item.title || item.url}`, onclick: () => onRemove(item, row) }, svgIcon('close')),
    );
  }
  return row;
}

function drawPage(tab) {
  const view = tab.error ? 'error' : tab.kind;
  // Only rebuild when the content differs, so typing in History isn't interrupted.
  const key = JSON.stringify([
    tab.id,
    view,
    view === 'error' && [tab.url, tab.error],
    view === 'start' && [state.bookmarks, state.recent],
  ]);
  if (key === drawnPage) return;
  drawnPage = key;
  const content = { start: startPage, history: historyPage, error: errorPage }[view]?.(tab);
  $('page').replaceChildren(...(content ? [content] : []));
}

function startPage() {
  const sheet = el('div', { class: 'sheet' }, el('h1', {}, 'New tab'));
  if (!state.bookmarks.length && !state.recent.length) {
    sheet.append(
      el('p', {}, 'Type in the field at the top left to open a site or search the web. As you use the browser, the same field also finds your open tabs, bookmarks and history.'),
      el('button', { class: 'action', onclick: focusAddress }, 'Search or enter address'),
    );
    return sheet;
  }
  if (state.bookmarks.length) {
    sheet.append(el('h2', {}, 'Bookmarks'), el('ul', {}, ...state.bookmarks.map((item) => linkRow(item))));
  }
  if (state.recent.length) {
    sheet.append(el('h2', {}, 'Recently visited'), el('ul', {}, ...state.recent.map((item) => linkRow(item))));
  }
  return sheet;
}

function historyPage() {
  const list = el('ul');
  const empty = el('p', {});
  const filter = el('input', { type: 'text', 'aria-label': 'Search history', placeholder: 'Search history', spellcheck: 'false' });
  let latest = 0;

  const refresh = async () => {
    const request = ++latest;
    const items = await api.listHistory(filter.value);
    if (request !== latest) return; // a newer search has been started
    list.replaceChildren(
      ...items.map((item) =>
        linkRow(item, async () => {
          await api.removeHistory(item.url);
          refresh();
        }),
      ),
    );
    empty.hidden = items.length > 0;
    empty.textContent = filter.value
      ? `No visited pages match “${filter.value}”.`
      : 'Pages you visit will be listed here.';
  };
  filter.addEventListener('input', refresh);

  const clear = el('button', { class: 'action quiet' }, 'Clear history');
  clear.addEventListener('click', async () => {
    if (!clear.dataset.sure) {
      clear.dataset.sure = 'yes';
      clear.textContent = 'Delete everything?';
      return;
    }
    await api.clearHistory();
    delete clear.dataset.sure;
    clear.textContent = 'Clear history';
    refresh();
  });
  clear.addEventListener('blur', () => {
    delete clear.dataset.sure;
    clear.textContent = 'Clear history';
  });

  refresh();
  return el('div', { class: 'sheet' }, el('h1', {}, 'History'), el('div', { class: 'history-tools' }, filter, clear), empty, list);
}

function explainError({ code, description }, host) {
  if (description === 'PAGE_CRASHED') return ['This page stopped working', 'Reload it to try again. Your other tabs are not affected.'];
  if (code === -106) return ['You are offline', 'Check your internet connection, then try again.'];
  if (code === -105) return [`Can’t find ${host}`, 'Check the address for typing mistakes.'];
  if (code <= -200 && code > -300) {
    return [`The connection to ${host} isn’t safe`, 'Its security certificate is not valid, so someone could be pretending to be this site. The page was not opened.'];
  }
  return [`Can’t open ${host}`, 'The site did not answer properly. It may be down, or the address may be wrong.'];
}

function errorPage(tab) {
  const [title, advice] = explainError(tab.error, hostOf(tab.url));
  const sheet = el(
    'div',
    { class: 'sheet' },
    el('h1', {}, title),
    el('p', {}, advice),
    el('button', { class: 'action', onclick: () => api.reload() }, 'Try again'),
  );
  const refused = [-102, -118, -107].includes(tab.error.code);
  if (refused && tab.url.startsWith('https:')) {
    const plain = tab.url.replace(/^https:/, 'http:');
    sheet.append(el('button', { class: 'action quiet', onclick: () => api.go(plain) }, 'Open without encryption'));
  }
  return sheet;
}

// ---- address field and suggestions ----------------------------------------------

function focusAddress() {
  document.body.classList.remove('no-sidebar');
  $('address').focus();
  $('address').select();
}

function stopTyping() {
  typing = false;
  results = [];
  $('results').hidden = true;
  $('tab-area').hidden = false;
  $('address').setAttribute('aria-expanded', 'false');
  $('address').removeAttribute('aria-activedescendant');
  if (activeTab()) showHost(activeTab());
}

let lastSuggestion = 0;
async function updateSuggestions() {
  const text = $('address').value;
  const request = ++lastSuggestion;
  selected = 0;
  if (!text.trim()) {
    results = [];
    drawResults();
    return;
  }
  const { target, rows } = await api.suggest(text);
  if (request !== lastSuggestion || !typing) return;

  const search = { icon: 'search', title: text, note: `Search with ${state.searchName}`, run: () => api.go(text, true) };
  const open = { icon: 'globe', title: text, note: 'Open this address', run: () => api.go(text) };
  results = target?.kind === 'url' ? [open, search] : [search];
  for (const row of rows) {
    results.push({
      title: row.title,
      url: row.url,
      note: { tab: 'Switch to this tab', bookmark: `Bookmark, ${hostOf(row.url)}`, history: hostOf(row.url) }[row.source],
      run: () => (row.source === 'tab' ? api.activateTab(row.id) : api.go(row.url)),
    });
  }
  drawResults();
}

function drawResults() {
  const showing = results.length > 0;
  $('results').hidden = !showing;
  $('tab-area').hidden = showing;
  $('address').setAttribute('aria-expanded', String(showing));
  $('results').replaceChildren(
    ...results.map((result, index) => {
      const row = el(
        'li',
        { role: 'option', id: `result-${index}`, 'aria-selected': String(index === selected) },
        result.icon ? svgIcon(result.icon) : siteIcon(result),
        el('span', { class: 'row-text' }, result.title),
        el('small', {}, result.note),
      );
      // mousedown, because the field losing focus would remove the row before a click lands.
      row.addEventListener('mousedown', (event) => {
        event.preventDefault();
        choose(result);
      });
      return row;
    }),
  );
  if (showing) {
    $('address').setAttribute('aria-activedescendant', `result-${selected}`);
    $(`result-${selected}`).scrollIntoView({ block: 'nearest' });
  } else {
    $('address').removeAttribute('aria-activedescendant');
  }
}

function choose(result) {
  result.run();
  $('address').blur();
}

$('address').addEventListener('focus', () => {
  typing = true;
  const tab = activeTab();
  $('address').value = tab?.kind === 'web' ? tab.url : '';
  $('address').select();
});
$('address').addEventListener('blur', stopTyping);
$('address').addEventListener('input', updateSuggestions);
$('address').addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter') {
    const text = $('address').value;
    // Row 0 always means "what I typed", even if suggestions are still loading.
    if (selected > 0) choose(results[selected]);
    else if (text.trim()) choose({ run: () => api.go(text) });
  } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    selected = (selected + step + results.length) % results.length;
    drawResults();
  } else if (event.key === 'Escape') {
    $('address').blur();
    api.focusPage();
  }
});

// ---- find in page ---------------------------------------------------------------

function closeFind() {
  if ($('find').hidden) return;
  $('find').hidden = true;
  $('find-text').value = '';
  $('find-count').textContent = '';
  api.stopFind();
}
const findStep = (forward) => $('find-text').value && api.find($('find-text').value, { forward, next: true });

$('find-text').addEventListener('input', () => {
  $('find-count').textContent = '';
  api.find($('find-text').value, {});
});
$('find-text').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') findStep(!event.shiftKey);
  if (event.key === 'Escape') {
    closeFind();
    api.focusPage();
  }
});
$('find-previous').addEventListener('click', () => findStep(false));
$('find-next').addEventListener('click', () => findStep(true));
$('find-close').addEventListener('click', closeFind);

// ---- wiring -----------------------------------------------------------------------

$('back').addEventListener('click', () => api.back());
$('forward').addEventListener('click', () => api.forward());
$('reload').addEventListener('click', () => (activeTab()?.loading ? api.stop() : api.reload()));
$('bookmark').addEventListener('click', () => api.toggleBookmark());
$('history').addEventListener('click', () => api.showHistory());
$('new-tab').addEventListener('click', () => api.newTab());

const commands = {
  'focus-address': focusAddress,
  'toggle-sidebar': () => document.body.classList.toggle('no-sidebar'),
  find: () => {
    document.body.classList.remove('no-sidebar');
    $('find').hidden = false;
    $('find-text').focus();
    $('find-text').select();
  },
};
api.onCommand((name) => commands[name]?.());
api.onFound(({ current, total }) => {
  $('find-count').textContent = $('find-text').value ? (total ? `${current} of ${total}` : 'No matches') : '';
});

function receive(next) {
  if (next.activeId !== state.activeId) closeFind();
  state = next;
  draw();
}
api.onState(receive);
api.getState().then(receive);

// Tell the main process where the web page goes: once now, because an observer
// only reports after the first frame is drawn, and then whenever it changes.
function reportPageArea() {
  const { x, y, width, height } = $('page').getBoundingClientRect();
  api.setPageArea({ x, y, width, height });
}
reportPageArea();
new ResizeObserver(reportPageArea).observe($('page'));
