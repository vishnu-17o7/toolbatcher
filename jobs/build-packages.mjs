// Builds the package list that the page searches.
//
//   npm run packages                          download everything and write public/data
//   node jobs/build-packages.mjs --keep DIR   keep the downloads in DIR and use them again next time
//   ... --offline-versions                    do not ask mise for the versions of its own tools
//   ... --remember FILE                       keep answers that never change here, to ask for much less next time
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
import { twinName } from '../src/core/names.js';
import { describeApps } from './lib/apps.mjs';
import { Answers } from './lib/answers.mjs';
import { readAqua, registryOf } from './lib/aqua.mjs';
import { describePackage, describeRegistry, foundInMise, leaveOut, linesOf, recommendedLine, versionLines } from './lib/assemble.mjs';
import { Brought } from './lib/brought.mjs';
import { readCasks } from './lib/casks.mjs';
import { checkList } from './lib/check-list.mjs';
import { readComputers } from './lib/computers.mjs';
import { FILES, FOR_EVERYBODY, newest } from './lib/conda.mjs';
import { download, stream } from './lib/download.mjs';
import { readFlathub } from './lib/flathub.mjs';
import { allowedSource, eachOf, openMise } from './lib/mise.mjs';
import { SAME_VERSIONS, chooseRepositories, findOrigins, wholeOf } from './lib/origins.mjs';
import { readRecipe, withoutRepairs } from './lib/recipes.mjs';
import { askNpm, findInRegistries } from './lib/registries.mjs';
import { onGitHub } from './lib/repositories.mjs';
import { openRepository } from './lib/repository.mjs';
import { Vulnerabilities } from './lib/vulnerabilities.mjs';
import { readWinget } from './lib/winget.mjs';

const CONDA = 'https://conda.anaconda.org/conda-forge';
const OSV = 'https://osv-vulnerabilities.storage.googleapis.com';
/** The parts of OSV that are about packages by their names. npm answers for itself. */
const REGISTRIES = ['PyPI', 'Go', 'crates.io', 'RubyGems'];
const OUTPUT = fileURLToPath(new URL('../public/data/', import.meta.url));

const { values: options } = parseArgs({
  options: { 'keep': { type: 'string' }, 'offline-versions': { type: 'boolean', default: false }, 'remember': { type: 'string' } },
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
const eachOn = (on, change) => Object.fromEntries(Object.entries(on).map(([computer, gets]) => [computer, change(gets, computer)]));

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
  leaveOut(found, popular);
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

/** One build of every package, and whether it needs Python: what people get on the first kind of computer that can have it. */
function buildsIn(found, lists) {
  const builds = new Map();
  for (const [name, entries] of found) {
    const computer = COMPUTERS.find((one) => entries[one]?.along >= 0);
    const [entry] = computer ? [entries[computer]] : Object.values(entries);
    const file = computer && lists[computer].of(entry.along).find(([other]) => other === name)[3];
    builds.set(name, { version: entry.ready, file, needsPython: entry.needsPython });
  }
  for (const { parts } of Object.values(lists)) for (const [name, version, , file] of parts) if (!builds.has(name)) builds.set(name, { version, file });
  return builds;
}

/** All versions of every package that anybody gets now, alone or because another one brings it along. */
function versionsIn(found, lists) {
  const versions = new Map();
  const see = (name, version) => (versions.has(name) ? versions.get(name).add(version) : versions.set(name, new Set([version])));
  for (const { parts } of Object.values(lists)) for (const [name, version] of parts) see(name, version);
  for (const [name, entries] of found) for (const { ready } of Object.values(entries)) see(name, ready);
  return versions;
}

const remembered = options.remember && existsSync(options.remember) ? JSON.parse(await readFile(options.remember, 'utf8')) : {};
const recipes = new Answers(readRecipe, remembered.recipes);
const registries = new Answers(findInRegistries, remembered.registries);
const mise = await openMise();
let list;
try {
  const read = async (name, address) => readFile(await file(name, address));
  const clone = (address) => openRepository(address, path.join(folder, path.basename(address, '.git')));
  const version = await mise.version();
  const [{ found, lists }, details, registry, aqua, repositoryReports, registryReports, stores] = await Promise.all([
    readConda(),
    read('channeldata.json', `${CONDA}/channeldata.json`).then((data) => JSON.parse(data.toString('utf8')).packages),
    mise.registry(),
    read(`aqua-${version}.yml`, registryOf(version)).then((data) => readAqua(data.toString('utf8'))),
    read('osv-GIT.zip', `${OSV}/GIT/all.zip`),
    Promise.all(REGISTRIES.map(async (name) => [name, await read(`osv-${name}.zip`, `${OSV}/${name}/all.zip`)])),
    Promise.all([readWinget(clone), readCasks(clone), askFlathub(read)]),
  ]);

  const builds = buildsIn(found, lists);
  const versions = versionsIn(found, lists);
  const origins = await findOrigins(builds, details, recipes, registries);
  /** How many questions have no answer so far, and what was the matter with most of them. */
  const unanswered = () => [`${many(recipes.open + registries.open)} questions got no answer so far`, ...[recipes.trouble, registries.trouble].filter(Boolean)].join('. Mostly: ');
  say(`${many(builds.size)} packages traced back to where they come from, ${unanswered()}`);

  const repositoryOf = (tool) => tool.repo && onGitHub(tool.repo);
  const byHand = new Map([...SAME_VERSIONS, ...popular.filter((tool) => tool.repo && condaName(tool)).map((tool) => [condaName(tool), repositoryOf(tool)])]);
  const wanted = new Map();
  const want = (repository, name) => {
    if (repository && !wanted.has(repository)) wanted.set(repository, new Set());
    if (repository && name) wanted.get(repository).add(name);
  };
  for (const [name, { repositories }] of origins) for (const repository of repositories) want(repository, name);
  for (const { repository } of aqua) want(repository);
  for (const tool of popular) want(repositoryOf(tool));
  for (const [name, repository] of byHand) want(repository, name);
  const vulnerabilities = new Vulnerabilities();
  let reports = vulnerabilities.addRepositories(repositoryReports, wanted);
  const namesIn = (registry) => [...origins].filter(([, origin]) => origin.registry === registry);
  for (const [name, zip] of registryReports) reports += vulnerabilities.addRegistry(name, zip, new Set(['stdlib', ...namesIn(name).map(([, origin]) => origin.name)]));
  try {
    const waiting = (name) => Object.values(found.get(name) ?? {}).map((entry) => newest(entry.versions.keys()));
    vulnerabilities.addAnswers('npm', await askNpm(new Map(namesIn('npm').map(([name, origin]) => [origin.name, new Set([...versions.get(name), ...waiting(name)])]))));
  } catch (error) {
    say(`npm could not be asked, so its packages count as not checked: ${error.message}`);
  }
  chooseRepositories(origins, vulnerabilities, (name) => versions.get(name) ?? new Set(), byHand);
  say(`${many(reports)} vulnerability reports read`);

  const answers = new Map();
  /** What is left of the problems of a version in one build of it. conda-forge repairs some of them itself. */
  const left = (problems, file) => withoutRepairs(problems, recipes.of(file)?.repairs?.map((id) => vulnerabilities.nameOf(id)));
  function problemsOf(name, version, file) {
    const id = `${name} ${version}`;
    if (!answers.has(id)) answers.set(id, vulnerabilities.in(version, origins.get(name)));
    return left(answers.get(id), file);
  }
  const suspects = new Set(Object.values(lists).flatMap(({ parts }) => parts.filter(([name, version]) => problemsOf(name, version)?.length).map(([, , , file]) => file)));
  const news = await recipes.look([...suspects].map((file) => [file, file]));
  say(`${many(suspects.size)} builds have known vulnerabilities by their version, ${many(news)} of them were looked at for repairs, ${unanswered()}`);

  /** What a package gets on each kind of computer, less the problems that conda-forge repaired in the very build it gets. */
  function repairOwn(name, on) {
    for (const [computer, gets] of Object.entries(on)) {
      if (!gets.problems?.length || !(gets.along >= 0)) continue;
      const [, , , file] = lists[computer].of(gets.along).find(([other]) => other === name);
      gets.problems = left(gets.problems, file);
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
  for (const row of rows) Object.assign(row.on, onFromMise(row.id, Object.keys(row.on), wholeOf(row.repository)));
  for (const tool of gaps) {
    const id = nameInGap(tool);
    const filled = onFromMise(id, Object.keys(tool.on).filter((computer) => tool.on[computer].id), origins.get(tool.name));
    for (const [computer, gets] of Object.entries(filled)) tool.on[computer] = { ...gets, id };
  }

  const programs = [...[...packages.values()].map((tool) => ({ tool, repository: origins.get(tool.name)?.project })), ...rows.map((row) => ({ tool: row, repository: row.repository }))];
  const { known, apps, filled } = describeApps(stores.flat(), popular, programs);
  say(`${many(apps.length + known.size)} apps, from ${stores.map((store) => many(store.length)).join(' + ')} packages. ${filled.length} fill a gap of a command-line tool`);

  /** The same with sums in the place of the lists of what comes along. */
  const sumUp = (name, on, brought) => eachOn(on, ({ along, ...gets }, computer) => (along >= 0 ? { ...gets, along: brought.sum(name, lists[computer].of(along)) } : gets));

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

  /** What conda-forge has of a tool that mise or a store has, for people who do without mise. */
  function findTwin(tool) {
    const its = condaName(tool) ? undefined : found.get(twinName(tool));
    if (!its) return undefined;
    const lines = tool.lines ? versionLines(eachOn(its, ({ versions }) => linesOf(versions, tool.lines, oldEnough)), vulnerabilities, {}, began) : [];
    return { on: eachOn(its, ({ ready }) => ({ version: ready })), lines: lines.map(({ line, on }) => ({ line, on: eachOn(on, ({ version }) => ({ version })) })) };
  }

  /** Where one of mise's own tools comes from. When conda-forge has it too, its name in a registry is known from there. */
  function originOfOwn(tool) {
    const { registry: its, name } = (tool.same ?? []).map((twin) => origins.get(twin)).find((origin) => origin?.registry) ?? {};
    return { ...(its && { registry: its, name }), ...wholeOf(repositoryOf(tool)) };
  }

  const gone = popular.filter((tool) => !condaName(tool) && twinName(tool) && !found.has(twinName(tool))).map(twinName);
  if (gone.length) say(`data/tools.json names these, but nobody can install them from conda-forge: ${gone.join(', ')}`);

  const missing = [];
  const popularRows = {};
  const popularBrought = new Brought(problemsOf);
  for (const tool of popular) {
    const name = condaName(tool);
    const { on: inStores, lines: storeLines } = known.get(tool.id) ?? {};
    if (!name && !own.includes(tool)) {
      if (inStores) popularRows[tool.id] = packPopular({ on: inStores, twin: findTwin(tool) });
      else missing.push(tool.id);
      continue;
    }
    const origin = name ? origins.get(name) : originOfOwn(tool);
    const entries = name ? found.get(name) : findOwn(tool);
    const described = name ? packages.get(name) : entries ? describePackage(tool.id, entries, undefined, vulnerabilities, oldEnough, origin) : { on: Object.fromEntries((madeFor.get(tool.id) ?? []).map((computer) => [computer, {}])) };
    if (!described || !Object.keys(described.on).length) {
      missing.push(tool.id);
      continue;
    }
    const lines = eachOn((tool.lines && entries) || {}, (entry) => entry.lines ?? linesOf(entry.versions, tool.lines, oldEnough));
    const choices = versionLines(lines, vulnerabilities, origin, began, storeLines);
    const on = { ...inStores, ...sumUp(name, described.on, popularBrought) };
    popularRows[tool.id] = packPopular({ ...described, on, lines: choices.map((line) => ({ ...line, on: sumUp(name, repairOwn(name, line.on), popularBrought) })), recommended: recommendedLine(tool.lines, choices), twin: findTwin(tool) });
  }

  const made = Math.floor(began / 1000);
  const byName = (a, b) => (a.name < b.name ? -1 : Number(a.name > b.name));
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
  // Even when something went wrong, the next run does not have to ask all of that again.
  if (options.remember) await writeFile(options.remember, JSON.stringify({ recipes: recipes.toKeep(Boolean(list)), registries: registries.toKeep(Boolean(list)) }));
}

await mkdir(OUTPUT, { recursive: true });
const write = (name, contents) => writeFile(path.join(OUTPUT, `${name}.json`), JSON.stringify(contents));
await Promise.all([write('popular', list.popular), write('packages', list.packages), write('apps', list.apps), ...COMPUTERS.map((computer) => write(`along-${computer}`, list.along[computer]))]);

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
