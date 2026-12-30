// Finds packages by name, by command or by description. Going through all of them takes a few milliseconds,
// so there is no index to build or to keep in step with the list.

import { idsOf } from './catalog.js';

// How good a match on a name is. A match on one of the other names in "words" counts for one less.
const EXACT = 0;
const START = 2;
const START_OF_A_PART = 4;
const ANYWHERE = 6;
const ONLY_DESCRIPTION = 8;

function matchName(name, query) {
  if (name === query) return EXACT;
  const at = name.indexOf(query);
  if (at < 0) return Infinity;
  if (at === 0) return START;
  return name.split(/[-_. /]/).some((part) => part.startsWith(query)) ? START_OF_A_PART : ANYWHERE;
}

/** Everything is put in small letters once, when the list arrives, and not again for each search. */
export function prepare(tools) {
  return tools.map((tool) => {
    const ids = idsOf(tool).map((id) => id.slice(id.indexOf(':') + 1));
    // Some are named after their place on GitHub, such as "FiloSottile/yubikey-agent". People look for the last part.
    const own = [...new Set([tool.name, ...ids, tool.command ?? ids[0], ids[0].slice(ids[0].lastIndexOf('/') + 1)].map((name) => name.toLowerCase()))];
    const text = [...own, ...tool.words, tool.about.toLowerCase()].join(' ');
    return { tool, own, words: tool.words, text };
  });
}

function rankOf({ tool, own, words }, query) {
  let best = ONLY_DESCRIPTION;
  for (const name of own) best = Math.min(best, matchName(name, query));
  for (const word of words) best = Math.min(best, matchName(word, query) + 1);
  // Well-known tools come first: npm finds Node.js before a package that is called npm.
  return tool.group ? best * 0.3 : best + 0.5;
}

const ORDER = ['tool', 'app', 'python', 'library'];

/** Tools and apps before Python packages before libraries, then short names, then the alphabet, then as in the list. */
function compare(a, b) {
  const kinds = ORDER.indexOf(a.tool.kind) - ORDER.indexOf(b.tool.kind);
  if (a.rank !== b.rank || kinds) return a.rank - b.rank || kinds;
  // Well-known tools stay in the order they were written down in, the most common first.
  if (a.tool.group && b.tool.group) return 0;
  const [one, other] = [a.tool.name.toLowerCase(), b.tool.name.toLowerCase()];
  return one.length - other.length || (one < other ? -1 : Number(one > other));
}

export function search(prepared, text) {
  const query = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!query) return [];
  const words = query.split(' ');
  return prepared
    .filter((one) => words.every((word) => one.text.includes(word)))
    .map((one) => ({ tool: one.tool, rank: rankOf(one, query) }))
    .sort(compare)
    .map(({ tool }) => tool);
}

/** How many letters to add, drop, change or swap to get from one word to the other, up to a limit. */
function distance(from, to, limit) {
  if (Math.abs(from.length - to.length) > limit) return Infinity;
  let before = [];
  let last = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (let i = 1; i <= from.length; i++) {
    const row = [i];
    for (let j = 1; j <= to.length; j++) {
      const same = from[i - 1] === to[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return Infinity;
    [before, last] = [last, row];
  }
  return last[to.length] <= limit ? last[to.length] : Infinity;
}

/** The tool that was probably meant when a search finds nothing. */
export function closest(prepared, text) {
  const query = text.trim().toLowerCase();
  if (query.length < 4 || query.length > 30) return undefined;
  const limit = query.length < 7 ? 1 : 2;
  let best;
  for (const { tool, own } of prepared) {
    if (tool.kind === 'library') continue;
    for (const name of own) {
      const far = distance(query, name, limit) + (tool.group ? 0 : 0.5) + (tool.kind === 'python' ? 0.25 : 0);
      if (far < (best?.far ?? Infinity)) best = { tool, far };
    }
  }
  return best?.tool;
}
