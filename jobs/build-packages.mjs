// Builds the package list that the page searches.
//
//   npm run packages                          download everything and write public/data
//   node jobs/build-packages.mjs --keep DIR   keep the downloads in DIR and use them again next time
//   ... --offline-versions                    do not ask mise for the versions of its own tools
//
// It only ever writes names, versions, dates and descriptions. It never runs or stores anybody's commands.

import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createZstdDecompress } from 'node:zlib';

import { DAY, FORMAT, SYSTEMS, packPopular, packRow } from '../src/core/list.js';
import { isByHand } from '../src/core/names.js';
import { checkList } from './lib/check-list.mjs';
import { FILES, Releases } from './lib/conda.mjs';
import { describePackage, describeRegistry, originOf, recommendedLine, systemsFromMise, versionLines } from './lib/assemble.mjs';
import { download, stream } from './lib/download.mjs';
import { eachOf, openMise } from './lib/mise.mjs';
import { eachRecord } from './lib/records.mjs';
import { Vulnerabilities } from './lib/vulnerabilities.mjs';

const WAIT_DAYS = 3;
const CONDA = 'https://conda.anaconda.org/conda-forge';
const OSV = 'https://osv-vulnerabilities.storage.googleapis.com';
const OUTPUT = fileURLToPath(new URL('../public/data/', import.meta.url));

const { values: options } = parseArgs({
  options: { 'keep': { type: 'string' }, 'offline-versions': { type: 'boolean', default: false } },
});

const began = Date.now();
const oldEnough = began - WAIT_DAYS * DAY;
const say = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)}s  ${text}`);

/** The bytes of a public file, from disk when it was kept from an earlier run. */
async function file(name, address) {
  const kept = options.keep && path.join(options.keep, name);
  if (kept && existsSync(kept)) return readFile(kept);
  const contents = await download(address, async (response) => Buffer.from(await response.arrayBuffer()));
  if (kept) {
    await mkdir(options.keep, { recursive: true });
    await writeFile(kept, contents);
  }
  return contents;
}

async function readReleases() {
  const releases = new Releases(oldEnough);
  // Two passes at most over the network: a file that breaks off is read again from the start, and reading a
  // package twice changes nothing.
  await Promise.all(Object.entries(FILES).map(async ([folder, systems]) => {
    const name = `${folder}.json.zst`;
    const add = (record) => releases.add(record, systems);
    const address = `${CONDA}/${folder}/repodata.json.zst`;
    const count = options.keep
      ? await eachRecord(Readable.from([await file(name, address)]).pipe(createZstdDecompress()), add)
      : await download(address, (response) => eachRecord(stream(response).pipe(createZstdDecompress()), add));
    say(`${folder}: ${count.toLocaleString('en')} builds`);
  }));
  const dropped = releases.dropImpossible();
  say(`${releases.packages.size.toLocaleString('en')} packages; ${dropped.toLocaleString('en')} times a system was left out because a package cannot work there`);
  return releases.packages;
}

const popularFile = JSON.parse(await readFile(new URL('../data/tools.json', import.meta.url), 'utf8'));
const popular = popularFile.tools.filter((tool) => !isByHand(tool.id));

const mise = await openMise();
let list;
try {
  const [entries, details, registry, pypiZip, gitZip] = await Promise.all([
    readReleases(),
    file('channeldata.json', `${CONDA}/channeldata.json`).then((data) => JSON.parse(data.toString('utf8')).packages),
    mise.registry(),
    file('osv-PyPI.zip', `${OSV}/PyPI/all.zip`),
    file('osv-GIT.zip', `${OSV}/GIT/all.zip`),
  ]);

  const origins = new Map([...entries.keys()].map((name) => [name, originOf(details[name])]));
  for (const tool of popular) {
    if (tool.repo && tool.id.startsWith('conda:')) origins.set(tool.id.slice(6), { ...origins.get(tool.id.slice(6)), repository: tool.repo });
  }
  const wanted = new Set([
    ...[...origins.values()].map((origin) => origin.repository),
    ...popular.map((tool) => tool.repo),
    ...registry.flatMap((tool) => tool.backends.filter((source) => source.startsWith('aqua:')).map((source) => source.slice(5).split('/').slice(0, 2).join('/').toLowerCase())),
  ].filter(Boolean));
  const vulnerabilities = new Vulnerabilities();
  const reports = vulnerabilities.addPypi(pypiZip) + vulnerabilities.addRepositories(gitZip, wanted);
  say(`${reports.toLocaleString('en')} vulnerability reports read`);

  const hidden = new Set(popular.flatMap((tool) => (tool.same ?? []).filter((name) => !name.startsWith('mise:'))));
  const packages = new Map();
  for (const [name, entry] of entries) {
    if (hidden.has(name)) continue;
    const tool = describePackage(name, entry, details[name], vulnerabilities, oldEnough, origins.get(name));
    if (tool) packages.set(name, tool);
  }
  const rows = describeRegistry(registry, packages, origins, popular);

  // Versions of mise's own tools. Its version service can be out of reach, and then the page says that the
  // version is decided while installing.
  const ownVersions = new Map();
  let misses = 0;
  async function askVersions(tool) {
    if (misses >= 12 && ownVersions.size === 0) return;
    try {
      ownVersions.set(tool, await mise.versions(tool));
    } catch {
      misses++;
    }
  }
  const own = popular.filter((tool) => !tool.id.startsWith('conda:'));
  await eachOf(own.map((tool) => tool.id), 6, askVersions);
  if (!options['offline-versions']) await eachOf(rows.map((row) => row.name), 8, askVersions);
  say(`${ownVersions.size} tools have versions from mise, ${misses} do not`);

  for (const row of rows) {
    const found = ownVersions.get(row.name);
    const parts = found && systemsFromMise(found, SYSTEMS, oldEnough);
    if (!parts) continue;
    const { ready, versions } = parts.linux;
    row.version = ready;
    row.day = Math.floor(versions.get(ready) / DAY) || undefined;
    row.problems = vulnerabilities.in(ready, { repository: row.repository });
  }

  const missing = [];
  const popularRows = {};
  for (const tool of popular) {
    let entry;
    let origin = { repository: tool.repo };
    if (tool.id.startsWith('conda:')) {
      const name = tool.id.slice(6);
      entry = entries.get(name);
      origin = { ...origins.get(name) };
    } else {
      const systems = tool.systems ?? SYSTEMS;
      const parts = ownVersions.has(tool.id) ? systemsFromMise(ownVersions.get(tool.id), systems, oldEnough) : undefined;
      const twin = (tool.same ?? []).map((name) => entries.get(name)).find(Boolean);
      const stand = twin && Object.values(twin.systems).find((system) => system.ready !== undefined);
      if (parts) entry = { systems: parts };
      else if (stand) entry = { systems: Object.fromEntries(systems.map((system) => [system, stand])) };
      else {
        popularRows[tool.id] = packPopular({ systems, versions: {} });
        continue;
      }
    }
    const described = entry && describePackage(tool.id.replace(/^conda:/, ''), entry, undefined, vulnerabilities, oldEnough, origin);
    if (!described) {
      missing.push(tool.id);
      continue;
    }
    const lines = tool.lines ? versionLines(entry, tool.lines, vulnerabilities, origin, oldEnough, began) : [];
    popularRows[tool.id] = packPopular({ ...described, lines, recommended: recommendedLine(tool.lines, lines) });
  }

  const made = Math.floor(began / 1000);
  const byName = (a, b) => (a.name < b.name ? -1 : 1);
  list = {
    popular: { format: FORMAT, made, wait: WAIT_DAYS, total: packages.size + rows.length + own.length, tools: popularRows },
    packages: {
      format: FORMAT,
      made,
      wait: WAIT_DAYS,
      conda: [...packages.values()].sort(byName).map(packRow),
      mise: rows.sort(byName).map((row) => packRow({ ...row, systems: SYSTEMS, versions: Object.fromEntries(SYSTEMS.map((system) => [system, row.version])) })),
    },
  };
  checkList(list, popular, missing);
} finally {
  await mise.close();
}

await mkdir(OUTPUT, { recursive: true });
await writeFile(path.join(OUTPUT, 'popular.json'), JSON.stringify(list.popular));
await writeFile(path.join(OUTPUT, 'packages.json'), JSON.stringify(list.packages));

const known = list.packages.conda.filter((row) => Array.isArray(row[5])).length;
const checked = list.packages.conda.filter((row) => row[5] === 1).length + known;
const summary = [
  `${list.popular.total.toLocaleString('en')} tools and packages`,
  `${list.packages.conda.length.toLocaleString('en')} from conda-forge, ${list.packages.mise.length} more from mise`,
  `${checked.toLocaleString('en')} checked for known vulnerabilities, ${known.toLocaleString('en')} have some`,
  `${list.packages.conda.filter((row) => Array.isArray(row[6])).length} have a newer version that is still waiting out its first ${WAIT_DAYS} days`,
];
for (const line of summary) say(line);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.map((line) => `- ${line}\n`).join(''));
