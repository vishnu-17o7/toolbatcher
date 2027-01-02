// The setups that this browser remembers, so that a lost link is no lost setup. They never leave the browser.
//
// Each one is stored as its link and read again with the same care as a link from somebody else. "id" is the moment
// it was started and "at" the moment it was last open. They stand in the order they were started in, the last one
// first, so that none changes its place while somebody looks at them.

import { readLink, writeLink } from './share.js';

export const MOST_KEPT = 8;

const isMoment = (value) => Number.isFinite(value) && value > 0;
const inOrder = (kept) => [...kept].sort((a, b) => b.id - a.id);

/** What the browser has stored, whoever wrote it there. */
export function readKept(text) {
  let stored;
  try {
    stored = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  const kept = new Map();
  for (const { id, at, link } of stored.filter(Boolean)) {
    const { name, tools } = readLink(String(link));
    if (isMoment(id) && isMoment(at) && tools.length) kept.set(id, { id, at, link: writeLink({ name, tools }), name, tools });
  }
  return inOrder([...kept.values()]).slice(0, MOST_KEPT);
}

export const writeKept = (kept) => JSON.stringify(kept.map(({ id, at, link }) => ({ id, at, link })));

/** With this setup as it is now. When there are too many, the one goes that was not opened for the longest time. */
export function keep(kept, { id, name, tools }, at) {
  if (!tools.length) return kept;
  const link = writeLink({ name, tools });
  const all = [{ id, at, link, ...readLink(link) }, ...kept.filter((other) => other.id !== id)];
  return inOrder(all.sort((a, b) => b.at - a.at).slice(0, MOST_KEPT));
}

export const forget = (kept, id) => kept.filter((one) => one.id !== id);

/** Somebody who makes the same setup every week has it once, not eight times. The one that was open last stays. */
export function withoutTwins(kept) {
  const last = new Map();
  for (const one of kept) if (!(last.get(one.link)?.at >= one.at)) last.set(one.link, one);
  return kept.filter((one) => last.get(one.link) === one);
}
