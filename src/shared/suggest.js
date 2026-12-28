'use strict';

const SOURCE_BONUS = { tab: 30, bookmark: 20, history: 0 };

function score(item, words, source, now) {
  const title = (item.title || '').toLowerCase();
  const address = item.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
  let total = 0;
  for (const word of words) {
    if (address.startsWith(word)) total += 50;
    else if (title.startsWith(word)) total += 40;
    else if (title.includes(word)) total += 20;
    else if (address.includes(word)) total += 10;
    else return 0; // every word has to appear somewhere
  }
  total += SOURCE_BONUS[source];
  total += Math.min(item.visits || 0, 20);
  if (item.last) {
    const days = (now - item.last) / 86_400_000;
    total += Math.max(0, 15 - days);
  }
  return total;
}

/** Rank open tabs, bookmarks and history against typed text. One row per address. */
function suggest(query, { tabs = [], bookmarks = [], history = [] }, limit = 8, now = Date.now()) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];

  const best = new Map();
  const collect = (items, source) => {
    for (const item of items) {
      if (!item.url) continue;
      const points = score(item, words, source, now);
      if (!points) continue;
      const current = best.get(item.url);
      if (current && current.points >= points) continue;
      best.set(item.url, {
        source,
        id: item.id,
        url: item.url,
        title: item.title || item.url,
        points,
      });
    }
  };
  // An open tab always wins over the same address elsewhere: switching beats reloading.
  collect(history, 'history');
  collect(bookmarks, 'bookmark');
  for (const tab of tabs) best.delete(tab.url);
  collect(tabs, 'tab');

  return [...best.values()]
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map(({ points, ...row }) => row);
}

module.exports = { suggest };
