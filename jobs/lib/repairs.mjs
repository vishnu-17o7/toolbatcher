// Finds out which known vulnerabilities conda-forge has already repaired in its own builds.
//
// conda-forge often puts a repair into a version that is out already and builds it once more. The number of the
// version stays the same, so by that alone the new build would still look bad. Every package has the recipe it was
// made from in it, with the names of all repairs that went in, and that is what this reads. It is a small part at
// the end of the file, so nothing else has to be downloaded.

import { zstdDecompressSync } from 'node:zlib';
import { parse } from 'yaml';

import { eachOf } from './mise.mjs';
import { entriesInZip } from './zip.mjs';

const CHANNEL = 'https://conda.anaconda.org/conda-forge';
/** Enough to hold the whole recipe of three packages in four. */
const FIRST_BYTES = 48 * 1024;
const MOST_BYTES = 8 * 1024 * 1024;
const LARGEST_RECIPE = 64 * 1024 * 1024;
const AT_ONCE = 24;
const TRIES = 2;

const ID = /CVE-\d{4}-\d{4,}|GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}/gi;
const idsIn = (text) => (text.match(ID) ?? []).map((id) => (/^cve/i.test(id) ? id.toUpperCase() : `GHSA${id.slice(4).toLowerCase()}`));

/** The files in a tar archive by name. Names that are too long for their place are cut off, which does no harm here. */
export function filesInTar(tar) {
  const text = (from, to) => tar.toString('utf8', from, to).replace(/\0.*$/s, '');
  const files = new Map();
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const size = parseInt(text(at + 124, at + 136).trim(), 8);
    if (!(size >= 0)) throw new Error('This tar file is damaged.');
    const folder = text(at + 345, at + 500);
    files.set(folder ? `${folder}/${text(at, at + 100)}` : text(at, at + 100), tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** What a patch says about itself, before the changes begin. */
const headOf = (patch) => patch.toString('utf8').split(/^(?:---|diff |Index: )/m, 1)[0];

/**
 * The vulnerabilities that the patches in a recipe repair, going by their file names and what their authors wrote
 * on top. Only patches that were really used for this very build count.
 */
export function repairsIn(files) {
  const ids = new Set();
  const text = files.get('info/recipe/rendered_recipe.yaml') ?? files.get('info/recipe/meta.yaml');
  if (!text) return ids;
  const recipe = parse(text.toString('utf8'), { logLevel: 'silent' });
  for (const { patches } of [recipe?.recipe?.source ?? recipe?.source].flat().filter(Boolean)) {
    for (const patch of [patches].flat().filter((name) => typeof name === 'string')) {
      for (const id of idsIn(patch)) ids.add(id);
      const written = files.get(`info/recipe/${patch}`) ?? files.get(`info/recipe/parent/${patch}`);
      if (written) for (const id of idsIn(headOf(written))) ids.add(id);
    }
  }
  return ids;
}

/** The last bytes of a file, and how many there are before them. Nothing when there is no such file. */
async function endOf(address, length) {
  const response = await fetch(address, { headers: { range: `bytes=-${length}` }, signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) return undefined;
  if (response.status !== 206) throw new Error(`answered with ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  return { bytes, skipped: Number(response.headers.get('content-range').split('/')[1]) - bytes.length };
}

/** The part of a package that says how it was made. */
async function recipeOf(file) {
  let length = FIRST_BYTES;
  for (;;) {
    const end = await endOf(`${CHANNEL}/${file}.conda`, length);
    const info = end && [...entriesInZip(end.bytes, end.skipped)].find(({ name }) => /^info-.*\.tar\.zst$/.test(name));
    if (!info) return new Map();
    if (info.offset >= end.skipped) return filesInTar(zstdDecompressSync(info.read(), { maxOutputLength: LARGEST_RECIPE }));
    length = end.skipped + end.bytes.length - info.offset;
    if (length > MOST_BYTES) return new Map();
  }
}

export class Repairs {
  #known;
  #used = new Set();
  #read;
  failed = 0;

  /** "known" is what an earlier run wrote down. A build never changes, so it does not have to be looked at again. */
  constructor(known = {}, read = recipeOf) {
    this.#known = new Map(Object.entries(known));
    this.#read = read;
  }

  /** Looks at the builds that are not known yet. One that can't be read counts as not repaired and is tried again next time. */
  async look(files) {
    for (const file of files) this.#used.add(file);
    const open = files.filter((file) => !this.#known.has(file));
    await eachOf(open, AT_ONCE, async (file) => {
      for (let attempt = 1; attempt <= TRIES; attempt++) {
        try {
          this.#known.set(file, [...repairsIn(await this.#read(file))].sort());
          return;
        } catch {
          if (attempt === TRIES) this.failed++;
        }
      }
    });
    return open.length;
  }

  /** What is left of the known vulnerabilities of a version in this build of it. */
  left(problems, file) {
    const repaired = this.#known.get(file);
    return repaired?.length && problems?.length ? problems.filter((id) => !repaired.includes(id)) : problems;
  }

  /** What the next run needs to know: only the builds that this one used. */
  toJSON() {
    return Object.fromEntries([...this.#used].filter((file) => this.#known.has(file)).sort().map((file) => [file, this.#known.get(file)]));
  }
}
