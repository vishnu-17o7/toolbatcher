// The setup somebody is putting together: a name and a list of tools, each with an optional version.
// "tools" is always a Map from id to tool, made by catalog.js.

import { LONGEST_NAME, MOST_TOOLS } from './share.js';
import { exactVersion, lineOf, whatYouGet } from './versions.js';

export const EMPTY = { name: '', tools: [] };

const plain = ({ id, version }) => (version === undefined ? { id } : { id, version });
const pinnable = (entry, tool) => tool && !tool.byHand && exactVersion(tool, entry.version) !== undefined;

/**
 * Whether everybody gets exactly the same versions, now and later. "able" is how many tools can have that at
 * all, and "never" names those that have no version in common for all of their systems.
 */
export function pinning(setup, tools) {
  const installed = setup.tools.filter(({ id }) => tools.has(id) && !tools.get(id).byHand);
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
      return version === entry.version ? entry : { id: entry.id, version, before: entry.version ?? null };
    }),
  };
}

/** Goes back to what was chosen before pinning, or to the line that an exact version from a link belongs to. */
export function unpin(setup, tools) {
  return {
    ...setup,
    tools: setup.tools.map((entry) => {
      if (entry.version === undefined) return entry;
      const version = entry.before === undefined ? lineOf(tools.get(entry.id) ?? { lines: [] }, entry.version)?.line : entry.before ?? undefined;
      return version === undefined ? { id: entry.id } : { id: entry.id, version };
    }),
  };
}

export function change(setup, action) {
  switch (action.type) {
    case 'add': {
      const known = new Set(setup.tools.map(({ id }) => id));
      const fresh = action.tools.filter(({ id }) => !known.has(id));
      return { name: setup.name || action.name || '', tools: [...setup.tools, ...fresh].slice(0, MOST_TOOLS) };
    }
    case 'remove': return { ...setup, tools: setup.tools.filter(({ id }) => id !== action.id) };
    case 'version':
      return { ...setup, tools: setup.tools.map((entry) => (entry.id === action.id ? { id: entry.id, ...(action.version && { version: action.version }) } : entry)) };
    case 'name': return { ...setup, name: [...action.name].slice(0, LONGEST_NAME).join('') };
    case 'pin': return pin(setup, action.tools);
    case 'unpin': return unpin(setup, action.tools);
    case 'open': return { name: action.setup.name, tools: action.setup.tools };
    case 'clear': return EMPTY;
    default: throw new Error(`Nothing is called ${action.type}.`);
  }
}

/** A tool as it goes into a setup: some start on a long-lived line instead of on the newest version. */
export const entryFor = (tool, version) => ({ id: tool.id, ...((version ?? tool.recommended) && { version: version ?? tool.recommended }) });

/**
 * What each entry comes to on one system. Only entries with the state "ready" may go into a command, so a
 * name that a link made up can never get there: it is in no list.
 */
export function resolve(setup, tools, system, complete) {
  return setup.tools.map((entry) => {
    const tool = tools.get(entry.id);
    if (!tool) return { entry: plain(entry), state: complete ? 'unknown' : 'loading' };
    if (tool.byHand) return { entry: plain(entry), tool, state: 'by-hand' };
    const get = whatYouGet(tool, entry.version, system);
    return { entry: plain(entry), tool, get, state: get.missing ? 'missing' : 'ready' };
  });
}

export const readyTools = (resolved) => resolved.filter(({ state }) => state === 'ready').map(({ entry }) => entry);
