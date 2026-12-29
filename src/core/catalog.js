// Joins the lists into the tools the page works with: data/tools.json, which people write, and the files that the
// job makes every hour.

import { daysOut } from './commands.js';
import { FORMAT, readApp, readBrought, readPopular, readRow, systemOf } from './list.js';
import { CONDA_FORGE, RELEASES } from './names.js';
import { whatYouGet } from './versions.js';

const NOWHERE = { on: {}, lines: [] };

export function checkFormat(list) {
  if (list?.format !== FORMAT) throw new Error('This list was made for another version of the page.');
  return list;
}

const withAlong = (on, tables) => Object.fromEntries(Object.entries(on).map(([computer, gets]) => [computer, { ...gets, along: readBrought(gets.along, tables) }]));

function readWithAlong(row, tables) {
  const { on, lines, ...facts } = readPopular(row);
  return { ...facts, on: withAlong(on, tables), lines: lines.map(({ line, on: gets }) => ({ line, on: withAlong(gets, tables) })) };
}

/**
 * The well-known tools, each in one of the groups. Only what some of them need is in none. One that nobody can install
 * any more is left out, unless it has a website to get it from.
 */
export function popularTools(written, list) {
  checkFormat(list);
  return written.tools.filter(({ id, link }) => list.tools[id] || link).map((tool) => ({
    ...tool,
    kind: tool.command ? 'tool' : 'app',
    words: (tool.words ?? []).map((word) => word.toLowerCase()),
    ...(list.tools[tool.id] ? readWithAlong(list.tools[tool.id], list) : NOWHERE),
  }));
}

/** Everything there is, the well-known tools first. "packages" and "apps" are the files with the rest. */
export function allTools(popular, packages, apps) {
  const list = checkFormat(packages);
  const known = new Map(popular.map((tool) => [tool.id, tool]));
  const others = [];
  const put = (tool) => others.push({ ...tool, lines: [], command: undefined });
  for (const [rows, prefix] of [[list.conda, CONDA_FORGE], [list.mise, ''], [list.aqua, RELEASES]]) {
    for (const row of rows) {
      const tool = readRow(row, prefix);
      const written = known.get(tool.id);
      if (written) written.hasScript = tool.hasScript;
      else put(tool);
    }
  }
  for (const row of checkFormat(apps).apps) put(readApp(row));
  return [...popular, ...others];
}

/** Whether something is one of the packages on conda-forge, which bring others along. */
const isPackage = (tool, get) => tool.id.startsWith(CONDA_FORGE) && !get.id;

/**
 * What an entry of a setup comes to on one kind of computer: the same as whatYouGet, and what comes along. That is
 * "alone" when nothing does, and undefined as long as it is not known. "along" has a list for each kind of computer
 * that was looked at so far. The well-known tools do not need it, their own file says it.
 */
export function lookAt(tool, { version, early } = {}, computer, along = {}, now = 0) {
  const get = whatYouGet(tool, version, computer);
  if (get.missing) return { missing: true, byHand: Boolean(tool.link), isThere: tool.skip?.[systemOf(computer)] === 'there' };
  if (early && get.newer) return { ...get.newer, id: get.id, checked: true, early: true, wait: daysOut(get.newer.day, now) };
  if (!isPackage(tool, get)) return { ...get, alone: true };
  const list = along[computer];
  const isListed = !tool.group && get.version === tool.on[computer].version;
  return list && isListed ? { ...get, along: readBrought(list.tools[tool.name], list) } : get;
}

/** Everything that a tool is called. An app has another name on each system. */
export const idsOf = ({ id, on = {} }) => [...new Set([id, ...Object.values(on).map((get) => get.id).filter(Boolean)])];

/** Finds a tool by any of its names, so that a link still works after an app also came to another system. */
export function byId(tools) {
  const own = new Map(tools.map((tool) => [tool.id, tool]));
  return new Map([...tools.flatMap((tool) => idsOf(tool).map((id) => [id, tool])), ...own]);
}
