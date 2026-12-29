// Builds the package list that the page searches.
//
//   npm run packages                          download everything and write public/data
//   node jobs/build-packages.mjs --keep DIR   keep the downloads in DIR and use them again next time
//   ... --offline-versions                    do not ask mise for the versions of its own tools
//   ... --repairs FILE                        remember here which builds have which repairs, to ask less next time
//
// It only ever writes names, versions, dates and descriptions. It never runs or stores anybody's commands.

import { createWriteStream, existsSync, statSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { allTools, popularTools } from '../src/core/catalog.js';
import { WAIT_DAYS } from '../src/core/commands.js';
import { COMPUTERS, DAY, FORMAT, packPopular, packRow } from '../src/core/list.js';
import { describeApps } from './lib/apps.mjs';
import { readAqua, registryOf } from './lib/aqua.mjs';
import { describePackage, describeRegistry, foundInMise, linesOf, originOf, recommendedLine, versionLines } from './lib/assemble.mjs';
import { Brought } from './lib/brought.mjs';
import { readCasks } from './lib/casks.mjs';
import { checkList } from './lib/check-list.mjs';
import { readComputers } from './lib/computers.mjs';
import { FILES, FOR_EVERYBODY } from './lib/conda.mjs';
import { download, stream } from './lib/download.mjs';
import { readFlathub } from './lib/flathub.mjs';
import { allowedSource, eachOf, openMise } from './lib/mise.mjs';
import { Repairs } from './lib/repairs.mjs';
import { openRepository } from './lib/repository.mjs';
import { Vulnerabilities } from './lib/vulnerabilities.mjs';
import { readWinget } from './lib/winget.mjs';

const CONDA = 'https://conda.anaconda.org/conda-forge';
const OSV = 'https://osv-vulnerabilities.storage.googleapis.com';
const OUTPUT = fileURLToPath(new URL('../public/data/', import.meta.url));

const { values: options } = parseArgs({
  options: { 'keep': { type: 'string' }, 'offline-versions': { type: 'boolean', default: false }, 'repairs': { type: 'string' } },
});

const began = Date.now();
const oldEnough = began - WAIT_DAYS * DAY;
const say = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)}s  ${text}`);
const many = (number) => number.toLocaleString('en');

const folder = options.keep ?? await mkdtemp(path.join(tmpdir(), 'toolbatcher-'));
await mkdir(folder, { recursive: true });

/** Downloads a public file, unless it was kept from an earlier run. Gives its place on this computer. */
async function file(name, address) {
  const place = path.join(folder, name);
  if (existsSync(place)) return place;
  await download(address, (response) => pipeline(stream(response), createWriteStream(`${place}.part`)));
  await rename(`${place}.part`, place);
  return place;
}

const written = JSON.parse(await readFile(new URL('../data/tools.json', import.meta.url), 'utf8'));
const popular = written.tools;
const condaName = (tool) => (tool.id.startsWith('conda:') ? tool.id.slice('conda:'.length) : undefined);

/** Everything on conda-forge: what each kind of computer finds under a name, and the lists of what comes along. */
async function readConda() {
  const rules = Object.fromEntries(popular.filter((tool) => tool.lines && condaName(tool)).map((tool) => [condaName(tool), tool.lines]));
  const places = Object.fromEntries(await Promise.all([FOR_EVERYBODY, ...Object.values(FILES)].map(async (name) => [name, await file(`${name}.json.zst`, `${CONDA}/${name}/repodata.json.zst`)])));
  say('package files downloaded');
  const found = new Map();
  const lists = {};
  // The largest first, so that no thread is left with the longest work at the end.
  const jobs = COMPUTERS.map((computer) => ({ computer, files: [places[FILES[computer]], places[FOR_EVERYBODY]], oldEnough, rules }))
    .sort((a, b) => statSync(b.files[0]).size - statSync(a.files[0]).size);
  await readComputers(jobs, (computer, { builds, packages, parts, brought, open }) => {
    lists[computer] = { parts, of: (along) => Array.from(brought[along], (number) => parts[number]) };
    for (const [name, entry] of packages) {
      if (!found.has(name)) found.set(name, {});
      found.get(name)[computer] = entry;
    }
    say(`${computer}: ${many(builds)} builds of ${many(packages.size)} packages, ${many(open)} without an answer to what comes along`);
  });
  return { found, lists };
}

/** Most of the list does not need Flathub, so it is made without Linux apps when Flathub cannot be reached. */
async function askFlathub(read) {
  try {
    return await readFlathub(read);
  } catch (error) {
    say(`Flathub could not be read, so only well-known apps have a line for Linux: ${error.message}`);
    return [];
  }
}

const repairs = new Repairs(options.repairs && existsSync(options.repairs) ? JSON.parse(await readFile(options.repairs, 'utf8')) : undefined);
const mise = await openMise();
let list;
try {
  const read = async (name, address) => readFile(await file(name, address));
  const clone = (address) => openRepository(address, path.join(folder, path.basename(address, '.git')));
  const version = await mise.version();
  const [{ found, lists }, details, registry, aqua, pypiZip, gitZip, stores] = await Promise.all([
    readConda(),
    read('channeldata.json', `${CONDA}/channeldata.json`).then((data) => JSON.parse(data.toString('utf8')).packages),
    mise.registry(),
    read(`aqua-${version}.yml`, registryOf(version)).then((data) => readAqua(data.toString('utf8'))),
    read('osv-PyPI.zip', `${OSV}/PyPI/all.zip`),
    read('osv-GIT.zip', `${OSV}/GIT/all.zip`),
    Promise.all([readWinget(clone), readCasks(clone), askFlathub(read)]),
  ]);

  const origins = new Map([...found.keys()].map((name) => [name, originOf(details[name])]));
  for (const tool of popular) {
    const name = condaName(tool);
    if (tool.repo && name) origins.set(name, { ...origins.get(name), repository: tool.repo });
  }
  const wanted = new Set([...[...origins.values(), ...aqua].map((origin) => origin.repository), ...popular.map((tool) => tool.repo)].filter(Boolean));
  const vulnerabilities = new Vulnerabilities();
  const reports = vulnerabilities.addPypi(pypiZip) + vulnerabilities.addRepositories(gitZip, wanted);
  say(`${many(reports)} vulnerability reports read`);

  const answers = new Map();
  function problemsOf(name, version, file) {
    const id = `${name} ${version}`;
    if (!answers.has(id)) answers.set(id, vulnerabilities.in(version, origins.get(name) ?? originOf(details[name])));
    return repairs.left(answers.get(id), file);
  }
  const suspects = new Set(Object.values(lists).flatMap(({ parts }) => parts.filter(([name, version]) => problemsOf(name, version)?.length).map(([, , , file]) => file)));
  const news = await repairs.look([...suspects]);
  say(`${many(suspects.size)} builds have known vulnerabilities by their version, ${many(news)} of them new, ${many(repairs.failed)} could not be looked at for repairs`);

  /** What a package gets on each kind of computer, less the problems that conda-forge repaired in the very build it gets. */
  function repairOwn(name, on) {
    for (const [computer, gets] of Object.entries(on)) {
      if (!gets.problems?.length || !(gets.along >= 0)) continue;
      const [, , , file] = lists[computer].of(gets.along).find(([other]) => other === name);
      gets.problems = repairs.left(gets.problems, file);
    }
    return on;
  }

  const hidden = new Set(popular.flatMap((tool) => (tool.same ?? []).filter((name) => !name.startsWith('mise:'))));
  const packages = new Map();
  for (const [name, entries] of found) {
    if (hidden.has(name)) continue;
    const tool = describePackage(name, entries, details[name], vulnerabilities, oldEnough, origins.get(name));
    if (!tool) continue;
    repairOwn(name, tool.on);
    packages.set(name, tool);
  }
  const rows = describeRegistry(registry, aqua, packages, origins, popular);
  const isNamed = (row) => row.id === row.name;

  // Versions of mise's own tools. Its version service can be out of reach, and then the page says that the
  // version is decided while installing. When most answers are missing there is no point in asking on.
  const ownVersions = new Map();
  let misses = 0;
  async function askVersions(tool) {
    if (misses >= 12 && misses > ownVersions.size) return;
    try {
      ownVersions.set(tool, await mise.versions(tool));
    } catch {
      misses++;
    }
  }
  const own = popular.filter((tool) => !tool.id.includes(':'));
  const gaps = [...packages.values()].filter((tool) => Object.values(tool.on).some(({ id }) => id && !id.includes(':')));
  const nameInGap = (tool) => Object.values(tool.on).find(({ id }) => id).id;
  await eachOf(own.map((tool) => tool.id), 6, askVersions);
  if (!options['offline-versions']) await eachOf([...gaps.map(nameInGap), ...rows.filter(isNamed).map((row) => row.id)], 8, askVersions);
  say(`${ownVersions.size} tools have versions from mise, ${misses} do not`);

  /** What mise's own tool comes to on some kinds of computer, as far as that is known. */
  function onFromMise(name, computers, origin) {
    const entries = ownVersions.has(name) && foundInMise(ownVersions.get(name), computers, oldEnough);
    return entries ? describePackage(name, entries, undefined, vulnerabilities, oldEnough, origin).on : {};
  }
  for (const row of rows) Object.assign(row.on, onFromMise(row.id, Object.keys(row.on), { repository: row.repository }));
  for (const tool of gaps) {
    const id = nameInGap(tool);
    const filled = onFromMise(id, Object.keys(tool.on).filter((computer) => tool.on[computer].id), origins.get(tool.name));
    for (const [computer, gets] of Object.entries(filled)) tool.on[computer] = { ...gets, id };
  }

  const programs = [...[...packages.values()].map((tool) => ({ tool, repository: origins.get(tool.name)?.repository })), ...rows.map((row) => ({ tool: row, repository: row.repository }))];
  const { known, apps, filled } = describeApps(stores.flat(), popular, programs);
  say(`${many(apps.length + known.size)} apps, from ${stores.map((store) => many(store.length)).join(' + ')} packages. ${filled.length} fill a gap of a command-line tool`);

  /** The same with sums in the place of the lists of what comes along. */
  const sumUp = (name, on, brought) => Object.fromEntries(Object.entries(on).map(([computer, { along, ...gets }]) => [computer, along >= 0 ? { ...gets, along: brought.sum(name, lists[computer].of(along)) } : gets]));

  /** Where mise's own tools run. The registry knows it for the downloads, and what mise makes itself runs everywhere. */
  const madeFor = new Map(registry.map((tool) => {
    const source = allowedSource(tool);
    return [tool.short, source?.startsWith('aqua:') ? aqua.find(({ id }) => id.toLowerCase() === source.slice(5).toLowerCase())?.computers ?? [] : COMPUTERS];
  }));

  /** What each computer finds of one of mise's own tools. conda-forge has most of them too, and can stand in for the versions. */
  function findOwn(tool) {
    const computers = madeFor.get(tool.id) ?? [];
    if (ownVersions.has(tool.id)) return foundInMise(ownVersions.get(tool.id), computers, oldEnough);
    const twin = (tool.same ?? []).map((name) => found.get(name)).find(Boolean);
    const stand = twin && Object.values(twin)[0];
    return stand && Object.fromEntries(computers.map((computer) => [computer, { versions: stand.versions, ready: stand.ready }]));
  }

  const missing = [];
  const popularRows = {};
  const popularBrought = new Brought(problemsOf);
  for (const tool of popular) {
    const name = condaName(tool);
    const inStores = known.get(tool.id)?.on;
    if (!name && !own.includes(tool)) {
      if (inStores) popularRows[tool.id] = packPopular({ on: inStores });
      else missing.push(tool.id);
      continue;
    }
    const origin = name ? origins.get(name) : { repository: tool.repo };
    const entries = name ? found.get(name) : findOwn(tool);
    const described = name ? packages.get(name) : entries ? describePackage(tool.id, entries, undefined, vulnerabilities, oldEnough, origin) : { on: Object.fromEntries((madeFor.get(tool.id) ?? []).map((computer) => [computer, {}])) };
    if (!described || !Object.keys(described.on).length) {
      missing.push(tool.id);
      continue;
    }
    const lines = Object.fromEntries(Object.entries(tool.lines ? entries ?? {} : {}).map(([computer, entry]) => [computer, entry.lines ?? linesOf(entry.versions, tool.lines, oldEnough)]));
    const choices = versionLines(lines, vulnerabilities, origin, began);
    const on = { ...inStores, ...sumUp(name, described.on, popularBrought) };
    popularRows[tool.id] = packPopular({ ...described, on, lines: choices.map((line) => ({ ...line, on: sumUp(name, repairOwn(name, line.on), popularBrought) })), recommended: recommendedLine(tool.lines, choices) });
  }

  const made = Math.floor(began / 1000);
  const byName = (a, b) => (a.name < b.name ? -1 : 1);
  const sorted = [...packages.values()].sort(byName);
  list = {
    popular: { format: FORMAT, made, tools: popularRows, parts: popularBrought.parts, sets: popularBrought.sets },
    packages: { format: FORMAT, made, conda: sorted.map(packRow), mise: rows.filter(isNamed).sort(byName).map(packRow), aqua: rows.filter((row) => !isNamed(row)).sort(byName).map(packRow) },
    apps: { format: FORMAT, made, apps: apps.sort(byName).map(packRow) },
    along: Object.fromEntries(COMPUTERS.map((computer) => {
      const brought = new Brought(problemsOf);
      const sums = sorted.filter(({ on }) => on[computer]?.along >= 0).map(({ name, on }) => [name, brought.sum(name, lists[computer].of(on[computer].along))]);
      return [computer, { format: FORMAT, made, tools: Object.fromEntries(sums), parts: brought.parts, sets: brought.sets }];
    })),
  };
  list.popular.total = allTools(popularTools(written, list.popular), list.packages, list.apps).length;
  say('what comes along is summed up');
  checkList(list, popular, missing);
} finally {
  await mise.close();
  if (!options.keep) await rm(folder, { recursive: true, force: true });
}

await mkdir(OUTPUT, { recursive: true });
const write = (name, contents) => writeFile(path.join(OUTPUT, `${name}.json`), JSON.stringify(contents));
await Promise.all([write('popular', list.popular), write('packages', list.packages), write('apps', list.apps), ...COMPUTERS.map((computer) => write(`along-${computer}`, list.along[computer]))]);
if (options.repairs) await writeFile(options.repairs, JSON.stringify(repairs));

const known = list.packages.conda.filter((row) => Array.isArray(row[5])).length;
const checked = list.packages.conda.filter((row) => row[5] === 1).length + known;
const summary = [
  `${many(list.popular.total)} tools and packages`,
  `${many(list.packages.conda.length)} from conda-forge, ${many(list.packages.mise.length + list.packages.aqua.length)} more from mise, ${many(list.apps.apps.length)} apps`,
  `${many(checked)} checked for known vulnerabilities, ${many(known)} have some`,
  ...COMPUTERS.map((computer) => {
    const { tools, sets } = list.along[computer];
    const sums = Object.values(tools);
    return `${computer}: ${many(sums.filter((sum) => sets[sum[3] ?? 0].length).length)} of ${many(sums.length)} bring along something with known vulnerabilities`;
  }),
  `${list.packages.conda.filter((row) => Array.isArray(row[6])).length} have a newer version that is still waiting out its first ${WAIT_DAYS} days`,
];
for (const line of summary) say(line);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.map((line) => `- ${line}\n`).join(''));
