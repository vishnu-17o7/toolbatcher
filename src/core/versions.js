// What the page says and does about versions: which one a person gets, whether an older line was picked, and
// what to write when everybody must get exactly the same.

import { isFromStore } from './names.js';

export const inLine = (version, line) => version === line || version.startsWith(`${line}.`);

/** The version line somebody asked for, such as 22, or the line that an exact version belongs to. */
export const lineOf = (tool, version) =>
  version === undefined ? undefined : tool.lines.find(({ line }) => inLine(version, line));

/**
 * What a person gets on one kind of computer: the version, when it came out, what is known to be wrong with it and
 * what comes along. "id" is there when the tool has another name on that computer.
 *
 * Only the versions in the list have a date and a check. Others can still be asked for, and then neither is known.
 * Of an app there is only the newest one.
 */
export function whatYouGet(tool, wanted, computer) {
  const gets = tool.on[computer];
  if (!gets) return { missing: true };
  if (wanted === undefined || isFromStore(gets.id)) return { ...gets, checked: gets.version !== undefined };
  const line = tool.lines.find((one) => one.line === wanted) ?? tool.lines.find(({ on }) => on[computer]?.version === wanted);
  if (line?.on[computer]) return { ...line.on[computer], checked: true };
  if (line && !gets.id) return { missing: true };
  if (gets.version === wanted) return { ...gets, newer: undefined, checked: true };
  return { version: wanted, id: gets.id, checked: false };
}

/** One exact version that everybody can install, or nothing when there is none. */
export function exactVersion(tool, wanted) {
  if (wanted === undefined) return tool.shared;
  const line = tool.lines.find((one) => one.line === wanted);
  if (!line) return wanted;
  const versions = new Set(Object.keys(tool.on).filter((computer) => !isFromStore(tool.on[computer].id)).map((computer) => line.on[computer]?.version));
  return versions.size === 1 ? [...versions][0] : undefined;
}

/** Whether a version that somebody asked for is a full version rather than a line such as 22. */
export const isExact = (tool, wanted) => wanted !== undefined && !tool.lines.some(({ line, on }) => line === wanted && !Object.values(on).some(({ version }) => version === line));
