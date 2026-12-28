// What the page says and does about versions: which one a person gets, whether an older line was picked, and
// what to write when everybody must get exactly the same.

import { SYSTEMS } from './list.js';

export const inLine = (version, line) => version === line || version.startsWith(`${line}.`);

/** The version line somebody asked for, such as 22, or the line that an exact version belongs to. */
export const lineOf = (tool, version) =>
  version === undefined ? undefined : tool.lines.find(({ line }) => inLine(version, line));

/**
 * What a person gets on one system: the version, when it came out and what is known to be wrong with it.
 * Only the versions in the list have a date and a check. Others can still be asked for, and then neither is known.
 */
export function whatYouGet(tool, wanted, system) {
  if (!tool.systems.includes(system)) return { missing: true };
  if (wanted === undefined) return { version: tool.versions[system], day: tool.day, problems: tool.problems, checked: Boolean(tool.versions[system]) };
  const line = tool.lines.find((one) => one.line === wanted) ?? tool.lines.find((one) => one.versions[system] === wanted);
  if (line) {
    if (!line.systems.includes(system)) return { missing: true };
    return { version: line.versions[system], day: line.day, problems: line.problems, checked: true };
  }
  if (tool.versions[system] === wanted) return { version: wanted, day: tool.day, problems: tool.problems, checked: true };
  return { version: wanted, checked: false };
}

/** One exact version that all of the tool's systems can install, or nothing when there is none. */
export function exactVersion(tool, wanted) {
  if (wanted === undefined) return tool.shared;
  const line = tool.lines.find((one) => one.line === wanted);
  if (!line) return wanted;
  const versions = new Set(line.systems.map((system) => line.versions[system]));
  return versions.size === 1 && line.systems.length === tool.systems.length ? [...versions][0] : undefined;
}

/** Whether a version that somebody asked for is a full version rather than a line such as 22. */
export const isExact = (tool, wanted) => wanted !== undefined && !tool.lines.some(({ line, versions }) => line === wanted && !Object.values(versions).includes(line));

export const systemsWithout = (tool) => SYSTEMS.filter((system) => !tool.systems.includes(system));
