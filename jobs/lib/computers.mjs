// Reads everything conda-forge has for each kind of computer and works out what every package brings along.
//
// That is a minute or two of hard work per kind of computer, so each gets a thread of its own.

import { createReadStream } from 'node:fs';
import { availableParallelism, freemem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createZstdDecompress } from 'node:zlib';

import { linesOf } from './assemble.mjs';
import { Releases } from './conda.mjs';
import { eachOf } from './mise.mjs';
import { eachRecord } from './records.mjs';

const MB = 1024 * 1024;
const MEMORY = 2000 * MB;

/** How often to think again before a package counts as one whose list can't be worked out. That is one in thirty. */
const ROUNDS = 20;

/**
 * What one kind of computer gets, as { packages, parts, brought }. Each package has its versions and "ready", the
 * version a person gets. "along" is the number of a list in "brought", or -1 when it could not be worked out. Such a
 * list holds numbers of "parts", which are [name, version, bytes, file]. The package itself is one of them. For names
 * that have a rule in "rules", the same is done for lines of older versions.
 */
export function settle(releases, rules = {}) {
  const numbers = new Map();
  const parts = [];
  const brought = [];
  function numberOf({ name, version, build, size, folder }) {
    const file = `${folder}/${name}-${version}-${build}`;
    if (!numbers.has(file)) numbers.set(file, parts.push([name, version, size, file]) - 1);
    return numbers.get(file);
  }
  /** Sets "along" and says whether that worked. Without any packages that fit together it can't be installed at all. */
  function solve(target, name, version) {
    const all = releases.shelf.solve(name, version, ROUNDS);
    target.along = all?.length ? brought.push(Uint32Array.from(all, numberOf)) - 1 : -1;
    target.impossible = all?.length === 0;
    return all !== undefined;
  }

  const packages = [...releases.packages].filter(([, { ready }]) => ready !== undefined);
  const open = packages.filter(([name, entry]) => !solve(entry, name, entry.ready)).length;

  for (const [name, rule] of Object.entries(rules)) {
    const entry = releases.packages.get(name);
    if (!entry || entry.ready === undefined || entry.impossible) continue;
    entry.lines = linesOf(entry.versions, rule, releases.oldEnough).filter((line) => {
      solve(line, name, line.version);
      return !line.impossible;
    });
  }
  return { packages: new Map(packages.filter(([, { impossible }]) => !impossible)), parts, brought, open };
}

async function readComputer({ computer, files, oldEnough, rules }) {
  const releases = new Releases(computer, oldEnough);
  let builds = 0;
  for (const file of files) builds += await eachRecord(createReadStream(file).pipe(createZstdDecompress()), (record) => releases.add(record));
  return { ...settle(releases, rules), builds };
}

if (!isMainThread) parentPort.postMessage(await readComputer(workerData));

/** Calls onRead(computer, result) for each of the jobs, as soon as it is done. As many run at once as this machine can take. */
export async function readComputers(jobs, onRead) {
  const atOnce = Math.max(1, Math.min(jobs.length, availableParallelism(), Math.floor(freemem() / MEMORY)));
  await eachOf(jobs, atOnce, async (job) => {
    const result = await new Promise((resolve, reject) => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: job, resourceLimits: { maxOldGenerationSizeMb: 2 * MEMORY / MB } });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error(`Reading ${job.computer} stopped early.`)));
    });
    onRead(job.computer, result);
  });
}
