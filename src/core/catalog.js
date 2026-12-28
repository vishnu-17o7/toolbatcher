// Joins the three lists into the tools the page works with: data/tools.json, which people write, and the
// two files that the job makes every hour.

import { FORMAT, readPopular, readRow } from './list.js';
import { CONDA_FORGE, isByHand } from './names.js';

const NO_VERSIONS = { systems: [], versions: {}, lines: [] };

function checkFormat(list) {
  if (list?.format !== FORMAT) throw new Error('This list was made for another version of the page.');
}

/** The well-known tools, each in one of the groups. One that nobody can install any more is left out. */
export function popularTools(written, list) {
  checkFormat(list);
  return written.tools.filter(({ id }) => isByHand(id) || list.tools[id]).map((tool) => ({
    kind: 'tool',
    ...tool,
    words: (tool.words ?? []).map((word) => word.toLowerCase()),
    ...(isByHand(tool.id) ? NO_VERSIONS : readPopular(list.tools[tool.id])),
    byHand: isByHand(tool.id),
  }));
}

/** Everything there is, the well-known tools first. */
export function allTools(popular, list) {
  checkFormat(list);
  const known = new Map(popular.map((tool) => [tool.id, tool]));
  const others = [];
  for (const [rows, prefix] of [[list.conda, CONDA_FORGE], [list.mise, '']]) {
    for (const row of rows) {
      const tool = readRow(row, prefix);
      const written = known.get(tool.id);
      if (written) written.hasScript = tool.hasScript;
      else others.push({ ...tool, lines: [], command: undefined, byHand: false });
    }
  }
  return [...popular, ...others];
}

export const byId = (tools) => new Map(tools.map((tool) => [tool.id, tool]));
