# Culture-Web-Browser-Project-

WIP (Web browser project using chromium)

A small Chromium-based browser, built with Electron. One field finds your open
tabs, bookmarks, history and the web. "Kade" is a working name (Dutch for quay).

## Start

You need Git and Node.js 24 (LTS).

```bash
npm install
npm start
```

The first start downloads Electron, so it takes a little longer.

| Command | What it does |
|---|---|
| `npm start` | Opens the browser |
| `npm test` | Tests the logic, in about a second |
| `npm run smoke` | Starts the real browser and checks that it works |
| `npm run dist` | Builds an installer for your own system in `dist/` |

## How to test

There are three levels. Run the first two before every push. CI runs them again
on GitHub, on Windows and Linux.

### 1. Logic tests (about a second)

```bash
npm test
```

These test the decisions, without opening a browser. You should see `# pass 18`
and `# fail 0`.

| File | What it checks |
|---|---|
| `tests/shared.test.js` | Whether typed text is an address or a search, and which suggestions come first |
| `tests/storage.test.js` | Saving history and bookmarks, and recovering from a damaged file |
| `tests/tab-manager.test.js` | Opening, closing and restoring tabs, error pages, pop-up floods |

To run one file: `node --test tests/storage.test.js`.
To run one test: `node --test --test-name-pattern="damaged" tests/*.test.js`.

### 2. Smoke test (under a minute)

```bash
npm run smoke
```

This starts the real browser with an empty profile, so your own bookmarks and
history are not touched. It opens a page, opens and closes a tab, and checks that
web pages can't reach the browser's internals. The window closes by itself and you
should see `Smoke test passed`.

### 3. Test by hand (about 10 minutes)

Run `npm start` and go through this list before every release, and after any
change to the interface. On a Mac, use Cmd instead of Ctrl.

**Browsing**

| Do this | This should happen |
|---|---|
| Type `wikipedia.org` and press Enter | The site opens and the field shows its name |
| Type `weather in leeds` and press Enter | DuckDuckGo shows search results |
| Click a link, then Back, Forward and Reload | Each one works, and Back is grey when there is nothing to go back to |
| Resize and maximise the window | The page always fills its area, with no gaps or overlap |
| Press `Ctrl+\` twice | The sidebar hides and returns, and the page resizes with it |
| Press `Ctrl+F` and search for a word | Matches are highlighted and counted |
| Play a video full screen, then press Esc | It fills the whole screen, then returns to normal |

**Tabs**

| Do this | This should happen |
|---|---|
| Press `Ctrl+T` | A new tab opens and you can type straight away |
| Open 10 tabs and switch quickly with `Ctrl+Tab` | The right page shows every time |
| Close a tab, then press `Ctrl+Shift+T` | The tab comes back |
| Close the last tab | An empty new tab appears, the window stays open |
| Middle-click a link | It opens in a background tab |
| Type part of the title of another open tab | "Switch to this tab" is in the list |

**Saved data**

| Do this | This should happen |
|---|---|
| Press `Ctrl+D` on a page | The bookmark icon turns yellow and the page is listed on a new tab |
| Close the browser and start it again | Your tabs, bookmarks and history are still there |
| Open History, search, and remove one item | Only that item disappears |
| Click Clear history twice | The list is empty, and still empty after a restart |
| Download a file | You choose where to save it, and Show opens its folder |

**Errors and security**

| Do this | This should happen |
|---|---|
| Open `doesnotexist.invalid` | "Can't find doesnotexist.invalid", with a Try again button |
| Turn off Wi-Fi and reload a page | An error page. Try again works once Wi-Fi is back |
| Open `expired.badssl.com` | "The connection isn't safe", and the page does not open |
| Open `http://neverssl.com` | "Not secure" appears in the address field |
| Type `javascript:alert(1)` and press Enter | It is searched for. No pop-up message appears |
| Type `file:///C:/` and press Enter | It is searched for. Your files are not shown |
| Let a site ask for your location or camera | You are asked first, and Block really blocks it |

### Start with a clean profile

Close the browser and delete its data folder. This removes your bookmarks,
history, cookies and logins in this browser.

| System | Folder |
|---|---|
| Windows | `%APPDATA%\Kade` |
| macOS | `~/Library/Application Support/Kade` |
| Linux | `~/.config/Kade` |

### Add your own test

Fixing a bug? First write a test that fails because of it, then fix the bug.
Tests use Node's built-in test runner:

```js
test('an address with a port is opened', () => {
  assert.equal(go('example.com:8080').url, 'https://example.com:8080/');
});
```

Logic in `src/shared/` and `tab-manager.js` never imports Electron, so it stays
easy to test. Keep it that way.

### Found a bug?

Create a GitHub issue with:

1. What you did, step by step
2. What you expected
3. What happened instead, with a screenshot
4. Your system, and the error text from the terminal if there is any

`F12` opens the developer tools for the current web page.

### When something fails

| Problem | Try this |
|---|---|
| `electron` is not recognised | Run `npm install` in the project folder |
| The first start hangs or fails while downloading | Check your connection. School networks sometimes block it |
| Nothing opens | Kade may already be running. Only one copy can be open at a time |
| `npm ci` fails on GitHub | `package-lock.json` is missing or out of date. Run `npm install` and commit it |
| CI fails but your computer passes | Open the red check on the pull request and read the first error |

## Set up GitHub once

Under **Settings > Rules**, protect `main`: require a pull request with one
approval, and require the two `test` checks to pass. On a free account, GitHub
may only enforce this for public repositories. If so, keep to it as an agreement
between the two of you.

Always commit `package-lock.json`. The pipelines use it to install exactly the
versions you have.

## How you work

1. Create an issue for one small thing.
2. Make a branch: `git switch -c feature/tab-drag`.
3. Open a pull request. CI tests it on Windows and Linux.
4. The other person reviews it. Don't merge code that neither of you can explain.

## Release

```bash
npm version minor        # changes the version and creates a tag, e.g. v0.2.0
git push --follow-tags
```

`npm version` commits directly to `main`, so with a protected branch, change the
version in a pull request and tag the merged commit instead:
`git tag v0.2.0 && git push origin v0.2.0`.

The release pipeline builds installers for Windows, macOS and Linux and puts them
in a **draft** release. Test them, then press Publish. The installers are not
signed, so Windows and macOS will warn people. Signing needs a paid certificate
(Windows) or Apple developer account (macOS).

## How the code fits together

```
src/main/       The main process: full access to the computer
  main.js         connects everything, answers requests from the interface
  tab-manager.js  opens, switches and closes tabs
  web-session.js  permissions and downloads
  storage.js      bookmarks, history and open tabs, as JSON files
  menus.js        menus and every keyboard shortcut
src/preload/    The only doorway between the interface and the main process
src/ui/         The interface: sidebar, start page, history, error pages
src/shared/     Pure logic: is this an address or a search? What to suggest?
src/config.js   Name, search engine, limits
```

Read it in this order: `shared/address.js`, `storage.js`, `tab-manager.js`,
`preload/ui.js`, `main.js`, `ui/ui.js`.

Two ideas explain most of the design:

- **A web page is a native view on top of our interface.** HTML can't be drawn
  over it. That is why suggestions appear in the sidebar, in place of the tabs,
  and not in a dropdown over the page.
- **Web pages are not trusted.** They run in a sandbox, have no preload script,
  and use a different session from our interface. The main process refuses
  requests from anything except our interface.

## Storage

Everything is on the user's own computer, in Electron's `userData` folder:
`bookmarks.json`, `history.json` and `tabs.json`. They are not encrypted.
Chromium stores cookies and site data itself. There is no password manager.

## Known limits

- Chrome extensions are not supported.
- Google and some other services may refuse sign-in in an Electron browser.
- Links that open a new window become a tab, so "Sign in with..." pop-ups that
  report back to the first page do not work yet.
- Protected video (Netflix, for example) does not play.
- There is no protection against known phishing sites. Don't use it for banking.

## Good first tasks

1. Drag tabs to reorder them (`tab-manager.js` gets `move(id, index)`; test it first).
2. A settings page for the search engine, saved with `JsonFile`.
3. A private tab that uses a session which is never saved to disk.
4. Block trackers with `session.webRequest`.
5. Your own idea: the reason someone would switch to this browser.
