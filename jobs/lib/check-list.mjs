// Refuses to publish a list that looks wrong. The page keeps showing the last good one instead.

import { COMPUTERS, readApp, readPopular, readRow } from '../../src/core/list.js';
import { STORES, isToolId, isVersion } from '../../src/core/names.js';

const FEWEST = { conda: 30_000, mise: 200, aqua: 1000 };
const FEWEST_APPS = { windows: 12_000, macos: 3000 };
const PREFIXES = { conda: 'conda:', mise: '', aqua: 'aqua:' };
/** At least this part of the packages on conda-forge must have an answer to what comes along. */
const SETTLED = 0.9;
const LONGEST_TEXT = 200;
const PROBLEM = /^[A-Za-z0-9][A-Za-z0-9:._-]{2,60}$/;

const isPlain = (text) => typeof text === 'string' && text.length <= LONGEST_TEXT;
const areProblems = (problems) => problems === undefined || (Array.isArray(problems) && problems.every((id) => PROBLEM.test(id)));

export function checkList({ popular, packages, apps, along }, tools, missing) {
  const wrong = [];
  if (missing.length) wrong.push(`no system can install these popular tools: ${missing.join(', ')}`);
  for (const [source, fewest] of Object.entries(FEWEST)) {
    if (packages[source].length < fewest) wrong.push(`only ${packages[source].length} packages from ${source}, expected at least ${fewest}`);
  }

  function checkGets(id, on) {
    for (const [computer, gets] of Object.entries(on)) {
      if (gets.id !== undefined && !isToolId(gets.id)) wrong.push(`${id} has a name on ${computer} that is not allowed`);
      if (id.startsWith('conda:') && gets.version === undefined && gets.id === undefined) wrong.push(`${id} has no version`);
      if (!areProblems(gets.problems) || !areProblems(gets.newer?.problems)) wrong.push(`${id} has a problem that is not a plain id`);
    }
  }

  const seen = new Map();
  for (const [source, prefix] of Object.entries(PREFIXES)) {
    for (const row of packages[source]) {
      const tool = readRow(row, prefix);
      if (!isToolId(tool.id)) wrong.push(`${JSON.stringify(tool.id)} is not an allowed name`);
      if (seen.has(tool.id)) wrong.push(`${tool.id} is listed twice`);
      if (!Object.keys(tool.on).length) wrong.push(`${tool.id} works nowhere`);
      if (![tool.about, ...tool.words].every(isPlain)) wrong.push(`${tool.id} has a description that is not plain text`);
      checkGets(tool.id, tool.on);
      seen.set(tool.id, tool);
    }
  }

  const packagesSeen = new Set();
  const inStore = (id, store) => id.startsWith(STORES[store]);
  for (const row of apps.apps) {
    const app = readApp(row);
    const ids = Object.entries(app.on).map(([computer, { id }]) => [computer.split('-')[0], String(id)]);
    if (!ids.length || !ids.every(([system, id]) => isToolId(id) && inStore(id, system))) wrong.push(`the app ${JSON.stringify(app.name)} has a name that is not allowed`);
    if (!app.name || ![app.name, app.about, ...app.words, ...Object.values(app.on).map(({ version = '' }) => version)].every(isPlain)) wrong.push(`${app.id} has a description that is not plain text`);
    for (const id of new Set(ids.map(([, id]) => id))) {
      if (packagesSeen.has(id)) wrong.push(`${id} is listed twice`);
      packagesSeen.add(id);
    }
  }
  for (const [system, fewest] of Object.entries(FEWEST_APPS)) {
    const number = [...packagesSeen].filter((id) => inStore(id, system)).length;
    if (number < fewest) wrong.push(`only ${number} apps for ${system}, expected at least ${fewest}`);
  }

  function checkTables(name, { parts, sets }) {
    if (sets[0]?.length !== 0) wrong.push(`${name}: the first set has to be the empty one`);
    if (!parts.every(([part, version, problems]) => isToolId(`conda:${part}`) && isVersion(version) && problems.length && areProblems(problems))) wrong.push(`${name}: something that comes along is not named right`);
    if (!sets.every((set) => set.every((number) => number in parts))) wrong.push(`${name}: a set names something that is not there`);
  }
  /** [others, MB, others without data, number of the set with the bad ones] */
  const isSum = ([count = 0, size = 0, unchecked = 0, set = 0], { sets }) =>
    [count, size, unchecked].every((number) => Number.isFinite(number) && number >= 0) && set in sets && unchecked + sets[set].length <= count;

  checkTables('popular', popular);
  for (const { id } of tools) {
    if (id.startsWith('conda:') && !seen.has(id)) wrong.push(`${id} is popular but not in the full list`);
    if (!popular.tools[id]) continue;
    const tool = readPopular(popular.tools[id]);
    if (!Object.keys(tool.on).length) wrong.push(`${id} works nowhere`);
    for (const { on } of [tool, ...tool.lines]) {
      checkGets(id, on);
      if (!Object.values(on).every((gets) => gets.along === undefined || isSum(gets.along, popular))) wrong.push(`${id} has a wrong count of what it brings along`);
    }
  }

  for (const computer of COMPUTERS) {
    const { tools: sums, ...tables } = along[computer];
    checkTables(computer, tables);
    const names = Object.keys(sums);
    if (!names.every((name) => seen.get(`conda:${name}`)?.on[computer])) wrong.push(`${computer}: counts for something that is not in the list`);
    if (!Object.values(sums).every((sum) => isSum(sum, tables))) wrong.push(`${computer}: a count is wrong`);
    const all = [...seen.values()].filter(({ id, on }) => id.startsWith('conda:') && on[computer] && !on[computer].id).length;
    if (names.length < all * SETTLED) wrong.push(`${computer}: only ${names.length} of ${all} packages have an answer to what comes along`);
  }
  if (wrong.length) throw new Error(`The list was not written, because:\n- ${wrong.slice(0, 20).join('\n- ')}`);
}
