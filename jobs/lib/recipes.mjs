// Reads the recipe that a build on conda-forge was made from. It is a small part at the end of every package, so nothing
// else has to be downloaded. It says two things that are written down nowhere else:
//
// - Where the source came from and what it is written in. That is the way to its names in the vulnerability data.
// - Which known vulnerabilities are already repaired in it. conda-forge often puts a repair into a version that is out
//   already and builds it once more. The number of the version stays the same, so by that alone it would still look bad.

import { zstdDecompressSync } from 'node:zlib';
import { parse } from 'yaml';

import { entriesInZip } from './zip.mjs';

const CHANNEL = 'https://conda.anaconda.org/conda-forge';
/** Enough to hold the whole recipe of three packages in four. */
const FIRST_BYTES = 48 * 1024;
const MOST_BYTES = 8 * 1024 * 1024;
const LARGEST_RECIPE = 64 * 1024 * 1024;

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

/** The compilers and such that a recipe asks for, by the language that they are for. */
const LANGUAGES = [
  ['Go', 'build', /^go(?:-c?go|-nocgo)?(?:_|$)/],
  ['Rust', 'build', /^rust(?:_|$)/],
  ['Node', 'build', /^(?:nodejs|yarn|pnpm)$/],
  ['Node', 'host', /^nodejs$/],
  ['Python', 'host', /^python$/],
];

/** A newer recipe also lists everything that was there while building. That is most of the file, and not needed here. */
const recipeIn = (text) => (text.startsWith('recipe:') ? text.split(/^(?=\w+:)/m, 1)[0] : text);

const MOST_ADDRESSES = 3;
const texts = (values) => values.flat().filter((value) => typeof value === 'string');
const namesIn = (list) => [list].flat(3).filter(Boolean).map((need) => String(need.source ?? need.spec ?? need.name ?? need).split(' ')[0]);

/**
 * What a recipe says: "from" has the addresses of its first source, "in" the languages it is written in, and "repairs"
 * the vulnerabilities that its patches repair, going by their file names and what their authors wrote on top. Only
 * patches that were really used for this very build count.
 */
export function factsIn(files) {
  const text = files.get('info/recipe/rendered_recipe.yaml') ?? files.get('info/recipe/meta.yaml');
  const written = text && parse(recipeIn(text.toString('utf8')), { logLevel: 'silent' });
  const recipe = written?.recipe ?? written ?? {};
  const sources = [recipe.source].flat().filter(Boolean);
  const from = sources.map(({ url, git_url: gitUrl, git }) => texts([url, gitUrl, git])).find((addresses) => addresses.length) ?? [];
  const needs = { build: namesIn(recipe.requirements?.build), host: namesIn(recipe.requirements?.host) };
  const languages = LANGUAGES.filter(([, where, pattern]) => needs[where].some((name) => pattern.test(name))).map(([language]) => language);
  const repairs = new Set();
  for (const patch of texts(sources.map(({ patches }) => [patches].flat()))) {
    for (const id of idsIn(patch)) repairs.add(id);
    const its = files.get(`info/recipe/${patch}`) ?? files.get(`info/recipe/parent/${patch}`);
    if (its) for (const id of idsIn(headOf(its))) repairs.add(id);
  }
  return {
    ...(from.length && { from: from.slice(0, MOST_ADDRESSES) }),
    ...(languages.length && { in: [...new Set(languages)] }),
    ...(repairs.size && { repairs: [...repairs].sort() }),
  };
}

/** The last bytes of a file, and how many there are before them. Nothing when there is no such file. */
async function endOf(address, length) {
  const response = await fetch(address, { headers: { range: `bytes=-${length}` }, signal: AbortSignal.timeout(30_000) }).catch(({ message, cause }) => {
    throw new Error(`conda-forge gave no answer: ${cause?.code ?? message}`);
  });
  if (response.status === 404) return undefined;
  if (response.status !== 206) throw new Error(`conda-forge answered with ${response.status}`);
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

/** What the recipe of a build says, such as "linux-64/git-2.53.0-pl5321h1a2b3c4_0". */
export const readRecipe = async (file) => factsIn(await recipeOf(file));

/** What is left of the known vulnerabilities of a version in a build that has these repairs in it. */
export const withoutRepairs = (problems, repairs) => (repairs && problems?.length ? problems.filter((id) => !repairs.includes(id)) : problems);
