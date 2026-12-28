// Refuses to publish a list that looks wrong. The page keeps showing the last good one instead.

import { readPopular, readRow } from '../../src/core/list.js';
import { isToolId } from '../../src/core/names.js';

const FEWEST = { conda: 30_000, mise: 200 };
const LONGEST_TEXT = 200;
const PROBLEM = /^[A-Za-z0-9][A-Za-z0-9:._-]{2,60}$/;

export function checkList({ popular, packages }, tools, missing) {
  const wrong = [];
  if (missing.length) wrong.push(`no system can install these popular tools: ${missing.join(', ')}`);
  for (const [source, fewest] of Object.entries(FEWEST)) {
    if (packages[source].length < fewest) wrong.push(`only ${packages[source].length} packages from ${source}, expected at least ${fewest}`);
  }

  const seen = new Set();
  for (const [source, prefix] of [['conda', 'conda:'], ['mise', '']]) {
    for (const row of packages[source]) {
      const tool = readRow(row, prefix);
      if (!isToolId(tool.id)) wrong.push(`${JSON.stringify(tool.id)} is not an allowed name`);
      if (seen.has(tool.id)) wrong.push(`${tool.id} is listed twice`);
      if (source === 'conda' && !tool.systems.every((system) => tool.versions[system])) wrong.push(`${tool.id} has no version`);
      if ([tool.about, ...tool.words].some((text) => typeof text !== 'string' || text.length > LONGEST_TEXT)) wrong.push(`${tool.id} has a description that is not plain text`);
      if ([...(tool.problems ?? []), ...(tool.newer?.problems ?? [])].some((id) => !PROBLEM.test(id))) wrong.push(`${tool.id} has a problem that is not a plain id`);
      seen.add(tool.id);
    }
  }
  for (const { id } of tools) {
    if (popular.tools[id] && !readPopular(popular.tools[id]).systems.length) wrong.push(`${id} works nowhere`);
    if (id.startsWith('conda:') && !seen.has(id)) wrong.push(`${id} is popular but not in the full list`);
  }
  if (wrong.length) throw new Error(`The list was not written, because:\n- ${wrong.slice(0, 20).join('\n- ')}`);
}
