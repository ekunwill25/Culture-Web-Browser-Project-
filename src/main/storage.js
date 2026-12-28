'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** A JSON file that saves itself shortly after a change, without half-written files. */
class JsonFile {
  constructor(file, fallback, delay = 500) {
    this.file = file;
    this.delay = delay;
    this.timer = null;
    this.data = this.#load(fallback);
  }

  #load(fallback) {
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
    try {
      const data = JSON.parse(text);
      if (data && typeof data === 'object' && Array.isArray(data) === Array.isArray(fallback)) {
        return data;
      }
    } catch {
      // handled below
    }
    // Keep the damaged file so its contents can still be rescued by hand.
    fs.renameSync(this.file, `${this.file}.damaged`);
    return fallback;
  }

  changed() {
    this.timer ??= setTimeout(() => this.flush(), this.delay);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this.data));
    fs.renameSync(temporary, this.file);
  }
}

/** Visited pages: one entry per address, newest first. */
class History {
  constructor(store, max) {
    this.store = store;
    this.max = max;
  }

  get entries() {
    return this.store.data;
  }

  add(url, title = '', now = Date.now()) {
    const index = this.entries.findIndex((entry) => entry.url === url);
    const [entry] = index >= 0 ? this.entries.splice(index, 1) : [{ url, title, visits: 0 }];
    entry.visits += 1;
    entry.last = now;
    if (title) entry.title = title;
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, this.max);
    this.store.changed();
  }

  setTitle(url, title) {
    const entry = this.entries.find((item) => item.url === url);
    if (!entry || entry.title === title) return;
    entry.title = title;
    this.store.changed();
  }

  remove(url) {
    this.store.data = this.entries.filter((entry) => entry.url !== url);
    this.store.changed();
  }

  clear() {
    this.store.data = [];
    this.store.flush(); // clearing should reach the disk straight away
  }
}

class Bookmarks {
  constructor(store) {
    this.store = store;
  }

  get entries() {
    return this.store.data;
  }

  has(url) {
    return this.entries.some((entry) => entry.url === url);
  }

  toggle(url, title) {
    if (this.has(url)) this.store.data = this.entries.filter((entry) => entry.url !== url);
    else this.entries.push({ url, title: title || url });
    this.store.changed();
  }
}

module.exports = { JsonFile, History, Bookmarks };
