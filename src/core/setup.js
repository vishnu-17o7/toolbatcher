// The setup somebody is putting together: a name and a list of tools, each with an optional version.
// "tools" in the arguments is always a Map from id to tool, made by catalog.js.
//
// What only matters while the page is open is kept beside that and never gets into a link: "kits" are the
// ones that were switched on, "given" is the name that a kit gave, an entry with "kit" came with one, "before"
// is its version before pinning, "early" says that somebody does not wait for its next version, "id" is the moment
// the setup was started, "isNew" says that it was started since the page was opened, and "removed" is what "Remove
// all" took away.

import { LONGEST_NAME, MOST_TOOLS } from './share.js';
import { lookAt } from './catalog.js';
import { systemOf } from './list.js';
import { isFromStore } from './names.js';
import { exactVersion, lineOf } from './versions.js';

export const EMPTY = { name: '', tools: [] };

const plain = ({ id, version }) => (version === undefined ? { id } : { id, version });

/** An entry with another version, or with none for the newest. */
function withVersion({ version: old, before, early, ...entry }, version) {
  return version ? { ...entry, version } : entry;
}

const pinnable = (entry, tool) => tool && exactVersion(tool, entry.version) !== undefined;

/**
 * Whether everybody gets exactly the same versions, now and later. "able" is how many tools can have that at
 * all, and "never" names those that have no version in common for all of their systems. Apps are not counted.
 */
export function pinning(setup, tools) {
  const installed = setup.tools.filter(({ id }) => tools.has(id) && !isFromStore(tools.get(id).id));
  const able = installed.filter((entry) => pinnable(entry, tools.get(entry.id)));
  return {
    on: able.length > 0 && able.every((entry) => entry.version === exactVersion(tools.get(entry.id), entry.version)),
    able: able.length,
    never: installed.filter((entry) => !able.includes(entry)).map(({ id }) => tools.get(id).name),
  };
}

export function pin(setup, tools) {
  return {
    ...setup,
    tools: setup.tools.map((entry) => {
      if (!pinnable(entry, tools.get(entry.id))) return entry;
      const version = exactVersion(tools.get(entry.id), entry.version);
      return version === entry.version ? entry : { ...withVersion(entry, version), before: entry.version ?? null };
    }),
  };
}

/** Goes back to what was chosen before pinning, or to the line that an exact version from a link belongs to. */
export function unpin(setup, tools) {
  return {
    ...setup,
    tools: setup.tools.map((entry) => {
      if (entry.version === undefined) return entry;
      const { before, version, ...rest } = entry;
      return withVersion(rest, before === undefined ? lineOf(tools.get(entry.id) ?? { lines: [] }, version)?.line : before);
    }),
  };
}

function add({ removed, ...setup }, entries) {
  const there = new Set(setup.tools.map(({ id }) => id));
  return { ...setup, tools: [...setup.tools, ...entries.filter(({ id }) => !there.has(id))].slice(0, MOST_TOOLS) };
}

/** The name that a kit gave goes with that kit, or once nothing is left. A name that somebody typed stays. */
function remove(setup, ids, kit) {
  const tools = setup.tools.filter(({ id }) => !ids.includes(id));
  const nameless = setup.name === setup.given && (!tools.length || setup.given === kit?.name);
  return { ...setup, tools, name: nameless ? '' : setup.name };
}

/** Whether all tools of a kit are in the setup, however they got there. */
export const hasKit = (setup, kit) => kit.tools.every((id) => setup.tools.some((entry) => entry.id === id));

/**
 * Switches a kit on, or off again so that the setup is as it was before: what somebody picked by hand stays,
 * and so does what another kit needs. If that leaves nothing to take out, all tools of the kit go, because a
 * click has to do something.
 */
function toggleKit(setup, { kit, kits, entries }) {
  const on = setup.kits ?? [];
  if (!hasKit(setup, kit)) {
    const more = add(setup, entries.map((entry) => ({ ...entry, kit: true })));
    return { ...more, kits: [...on, kit.id], ...(!setup.name && { name: kit.name, given: kit.name }) };
  }
  const needed = kits.filter((other) => other.id !== kit.id && on.includes(other.id) && hasKit(setup, other)).flatMap(({ tools }) => tools);
  const came = setup.tools.filter((entry) => entry.kit && kit.tools.includes(entry.id) && !needed.includes(entry.id)).map(({ id }) => id);
  return { ...remove(setup, on.includes(kit.id) && came.length ? came : kit.tools, kit), kits: on.filter((id) => id !== kit.id) };
}

/** A setup starts with its first tool. One from a link does so when somebody accepts or changes it. */
const start = (setup, { type, at }) => (at !== undefined && type !== 'open' && setup.id === undefined && setup.tools.length ? { ...setup, id: at, isNew: true } : setup);

export const change = (setup, action) => start(step(setup, action), action);

/** The tools that something would add or take away, to show them before anybody clicks. */
export function changedBy(setup, action) {
  const [before, after] = [setup, change(setup, action)].map(({ tools }) => tools.map(({ id }) => id));
  return [...before.filter((id) => !after.includes(id)), ...after.filter((id) => !before.includes(id))];
}

function step(setup, action) {
  switch (action.type) {
    case 'add': return add(setup, action.tools);
    case 'remove': return remove(setup, action.ids);
    case 'kit': return toggleKit(setup, action);
    case 'version':
      return { ...setup, tools: setup.tools.map((entry) => (entry.id === action.id ? withVersion(entry, action.version) : entry)) };
    case 'early':
      return { ...setup, tools: setup.tools.map((entry) => (entry.id === action.id ? { ...entry, early: action.on } : entry)) };
    case 'name': return { ...setup, name: [...action.name].slice(0, LONGEST_NAME).join('') };
    case 'pin': return pin(setup, action.tools);
    case 'unpin': return unpin(setup, action.tools);
    case 'accept': return setup;
    case 'open': {
      const { name, tools, id } = action.setup;
      return { name, tools, ...(id !== undefined && { id }) };
    }
    case 'clear': return { ...EMPTY, removed: setup };
    case 'restore': return setup.removed ?? setup;
    default: throw new Error(`Nothing is called ${action.type}.`);
  }
}

/** A tool as it goes into a setup: some start on a long-lived line instead of on the newest version. */
export const entryFor = (tool, version) => ({ id: tool.id, ...((version ?? tool.recommended) && { version: version ?? tool.recommended }) });

/**
 * A few tools only work beside others on some systems. Those have to be there first, so they get their place before
 * them, also when nobody chose them.
 */
function withNeeded(entries, tools, system) {
  const sorted = new Map();
  for (const entry of entries) {
    const tool = tools.get(entry.id);
    for (const needed of (tool?.needs?.[system] ?? []).map((id) => tools.get(id)).filter(Boolean)) {
      const its = entries.find(({ id }) => tools.get(id) === needed) ?? { id: needed.id, neededBy: tool.name };
      if (!sorted.has(its.id)) sorted.set(its.id, its);
    }
    sorted.set(entry.id, entry);
  }
  return [...sorted.values()];
}

/**
 * What each entry comes to on one kind of computer. Only entries with the state "ready" may go into a command, so a
 * name that a link made up can never get there: it is in no list. "neededBy" names the tool that something is only
 * there for.
 */
export function resolve(setup, tools, computer, { complete, along, now }) {
  return withNeeded(setup.tools, tools, systemOf(computer)).map(({ neededBy, ...entry }) => {
    const tool = tools.get(entry.id);
    if (!tool) return { entry: plain(entry), state: complete ? 'unknown' : 'loading' };
    const get = lookAt(tool, entry, computer, along, now);
    const state = get.byHand ? 'by-hand' : get.isThere ? 'there' : get.missing ? 'missing' : 'ready';
    return { entry: plain(entry), tool, get, state, ...(neededBy && { neededBy }) };
  });
}

export const readyItems = (resolved) => resolved.filter(({ state }) => state === 'ready');

/**
 * Everything that goes onto the computer: how much there is to download, and how much of it nobody can check. An app
 * only counts as something of unknown size.
 */
export function addUp(items) {
  const sum = { tools: 0, others: 0, size: 0, unchecked: 0, unknown: 0 };
  for (const { get } of items) {
    if (!isFromStore(get.id)) {
      sum.tools++;
      if (get.problems === undefined) sum.unchecked++;
    }
    if (get.along) {
      sum.others += get.along.count;
      sum.size += get.along.size;
      sum.unchecked += get.along.unchecked;
    } else {
      sum.unknown++;
    }
  }
  return sum;
}
