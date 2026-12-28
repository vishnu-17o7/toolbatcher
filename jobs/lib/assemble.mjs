// Puts the pieces together: what conda-forge has, what mise knows, what is popular, and what is vulnerable.
// Nothing here touches the network, so all of it can be tested with small made-up lists.

import { isToolId, isVersion, plainText } from '../../src/core/names.js';
import { DAY, SYSTEMS } from '../../src/core/list.js';
import { commonVersion, newest } from './conda.mjs';
import { compareVersions, isTestRelease } from './conda-version.mjs';
import { allowedSource } from './mise.mjs';
import { pypiNameIn, repositoryIn } from './vulnerabilities.mjs';

const LONGEST_ABOUT = 110;
const MOST_LINES = 6;
const HALF_A_YEAR = 182 * DAY;

const dayOf = (stamp) => (stamp > 0 ? Math.floor(stamp / DAY) : undefined);

// Packages that exist to be used by other packages. There is no field that says so, but their names do.
const PART_START = /^(_|lib|r-|perl-|rb-|ros-|xorg-|xcb-|fonts?-|gst-|lua-|octave-|mingw|m2-|m2w64-|msys2-|vc\d|vs\d|sysroot|kernel-headers|types-|cross-python|rust-std-|terraform-provider-|vale-styles-|(gcc|gxx|gfortran|clang|clangxx|binutils|ld)_(impl_)?(linux|osx|win))/;
const PART_END = /(-devel|-dev|-static|-headers|-data|-libs?|-stubs|-common|-tests|-conda-(x86_64|i686|aarch64|ppc64le|s390x)|_(linux|osx|win)-[a-z0-9]+|-cos\d.*|-with-[a-z0-9-]+)$/;
const NOT_A_PART = new Set(['r-base', 'lua']);

// Programs with Python inside, which look just like Python packages in the data. Found by reading the names.
const PROGRAMS = new Set([
  'cppcheck', 'distcc', 'emscripten', 'emsdk', 'gdb', 'google-cloud-sdk', 'grass', 'jdtls', 'kitty', 'lcov', 'ledger', 'linux-perf',
  'lldb', 'ltex-ls', 'lyx', 'meld', 'mupdf', 'paraview', 'qgis', 'tracy-profiler', 'util-linux', 'vcpkg', 'verilator', 'xpra',
]);

/** tool, python or library. A guess that decides the order of search results and one short note. */
export function kindOf(name, needsPython, details) {
  if (!NOT_A_PART.has(name) && (PART_START.test(name) || PART_END.test(name))) return 'library';
  if (needsPython) return PROGRAMS.has(name) ? 'tool' : 'python';
  return Object.keys(details?.run_exports ?? {}).length ? 'library' : 'tool';
}

/** Where a conda-forge package comes from, to look it up in the vulnerability data. */
export function originOf(details) {
  const addresses = [details?.source_url, details?.source_git_url, details?.dev_url, details?.home].flat().filter(Boolean);
  return {
    pypi: addresses.map(pypiNameIn).find(Boolean),
    repository: addresses.map(repositoryIn).find((found) => found && !found.startsWith('conda-forge/')),
  };
}

/** The known problems of several versions together, or nothing when one of them could not be checked. */
function problemsIn(vulnerabilities, versions, origin) {
  const answers = [...new Set(versions)].map((version) => vulnerabilities.in(version, origin));
  if (answers.includes(undefined)) return undefined;
  return [...new Set(answers.flat())].sort();
}

/** One conda-forge package, or nothing when no system can install it yet. */
export function describePackage(name, entry, details, vulnerabilities, oldEnough, origin = originOf(details)) {
  const systems = SYSTEMS.filter((system) => entry.systems[system]?.ready !== undefined);
  if (!systems.length || !isToolId(`conda:${name}`)) return undefined;
  const parts = systems.map((system) => entry.systems[system]);
  const versions = Object.fromEntries(systems.map((system) => [system, entry.systems[system].ready]));
  const ready = [...new Set(Object.values(versions))];

  let newer;
  for (const part of parts) {
    const latest = newest(part.versions.keys());
    if (latest === undefined || isTestRelease(latest) || compareVersions(latest, part.ready) <= 0) continue;
    if (newer && compareVersions(latest, newer.version) <= 0) continue;
    newer = { version: latest, day: dayOf(part.versions.get(latest)), problems: vulnerabilities.in(latest, origin) };
  }

  return {
    name,
    about: plainText(details?.summary, LONGEST_ABOUT),
    systems,
    kind: kindOf(name, entry.needsPython, details),
    hasScript: Boolean(details?.post_link || details?.pre_link),
    versions,
    day: dayOf(Math.max(...parts.map((part) => part.versions.get(part.ready) ?? 0))),
    problems: problemsIn(vulnerabilities, ready, origin),
    newer,
    shared: ready.length > 1 ? commonVersion(parts, oldEnough) : undefined,
    words: [],
  };
}

const RELEASE = /^\d+(\.\d+)*$/;

/** The same shape as a conda-forge package's systems, made from the versions that mise lists. */
export function systemsFromMise(versions, systems, oldEnough) {
  const known = new Map(versions.filter(({ version }) => RELEASE.test(version)).map(({ version, released }) => [version, released ?? 0]));
  const ready = newest([...known].filter(([, stamp]) => stamp <= oldEnough).map(([version]) => version));
  if (ready === undefined) return undefined;
  return Object.fromEntries(systems.map((system) => [system, { versions: known, ready }]));
}

const LINE_RULES = {
  major: { parts: 1, keep: () => true },
  minor: { parts: 2, keep: () => true },
  even: { parts: 1, keep: (line) => line % 2 === 0 },
  java: { parts: 1, keep: (line) => line === 8 || line === 11 || (line >= 17 && (line - 17) % 4 === 0) },
};

/** Lines such as Node 24 or Python 3.13, newest first, each with the release that every system gets from it. */
export function versionLines(entry, rule, vulnerabilities, origin, oldEnough, now) {
  const { parts, keep } = LINE_RULES[rule];
  const systems = SYSTEMS.filter((system) => entry.systems[system]);
  const lines = new Map();
  for (const system of systems) {
    for (const [version, stamp] of entry.systems[system].versions) {
      if (stamp > oldEnough || isTestRelease(version)) continue;
      const pieces = version.split('.');
      const line = pieces.slice(0, parts).join('.');
      if (pieces.length < parts || !RELEASE.test(line) || !isVersion(line) || !keep(Number(line))) continue;
      if (!lines.has(line)) lines.set(line, { line, began: stamp, found: {} });
      const known = lines.get(line);
      known.began = Math.min(known.began, stamp || known.began);
      const best = known.found[system];
      if (!best || compareVersions(version, best.version) > 0) known.found[system] = { version, stamp };
    }
  }
  const sorted = [...lines.values()].sort((a, b) => compareVersions(b.line, a.line)).slice(0, MOST_LINES);
  return sorted.map(({ line, began, found }) => {
    const versions = Object.fromEntries(Object.entries(found).map(([system, { version }]) => [system, version]));
    return {
      line,
      versions,
      systems: systems.filter((system) => found[system]),
      day: dayOf(Math.max(...Object.values(found).map(({ stamp }) => stamp))),
      problems: problemsIn(vulnerabilities, Object.values(versions), origin),
      settled: now - began >= HALF_A_YEAR,
    };
  });
}

/**
 * The line to start people on. Node and Java bring out releases that are only looked after for a few months,
 * so the newest long-lived line is a better start than the newest version. Node's even lines count as
 * long-lived half a year after they begin.
 */
export function recommendedLine(rule, lines) {
  if (rule === 'even') return lines.find((line) => line.settled)?.line;
  if (rule === 'java') return lines[0]?.line;
  return undefined;
}

const FILLER = new Set('and are for from into that the this with your you its can'.split(' '));
const wordsIn = (text) => new Set((text ?? '').toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((word) => !FILLER.has(word)));

/** Whether two descriptions are about the same thing: most words of the shorter one are in the other. */
export function soundAlike(one, other) {
  const [short, long] = [wordsIn(one), wordsIn(other)].sort((a, b) => a.size - b.size);
  if (short.size < 2) return false;
  return [...short].filter((word) => long.has(word)).length / short.size >= 0.6;
}

/** The conda-forge package that is the same program as one of mise's tools, if there is one. */
function twinOf(tool, words, packages, originByName, byRepository) {
  for (const source of tool.backends) {
    const [kind, address] = [source.slice(0, source.indexOf(':')), source.slice(source.indexOf(':') + 1).toLowerCase()];
    if (kind === 'conda' && packages.has(address)) return packages.get(address);
    if (['aqua', 'github', 'ubi'].includes(kind)) {
      const relatives = byRepository.get(address.split('/').slice(0, 2).join('/')) ?? [];
      const twin = relatives.find((other) => words.includes(other.name)) ?? (relatives.length === 1 ? relatives[0] : undefined);
      if (twin) return twin;
    }
    if (['pypi', 'pipx'].includes(kind) && originByName.get(address)?.pypi === address) return packages.get(address);
  }
  const namesake = packages.get(tool.short);
  if (!namesake) return undefined;
  return tool.backends[0].startsWith('core:') || soundAlike(tool.description, namesake.about) ? namesake : undefined;
}

/**
 * The tools that only mise knows. A program that conda-forge has as well becomes extra search words on that
 * package instead, so nothing shows up twice.
 */
export function describeRegistry(registry, packages, originByName, popular) {
  const covered = new Set(popular.flatMap((tool) => [tool.id, ...(tool.same ?? []).map((name) => name.replace(/^mise:/, ''))]));
  const byRepository = new Map();
  for (const tool of packages.values()) {
    const { repository } = originByName.get(tool.name) ?? {};
    if (!repository || tool.kind === 'library') continue;
    if (!byRepository.has(repository)) byRepository.set(repository, []);
    byRepository.get(repository).push(tool);
  }

  const rows = [];
  for (const tool of registry) {
    if (!isToolId(tool.short) || tool.short.includes(':') || covered.has(tool.short)) continue;
    const words = [...new Set([tool.short, ...(tool.aliases ?? []), ...(tool.bins ?? [])])].filter((word) => isToolId(word));
    const twin = twinOf(tool, words, packages, originByName, byRepository);
    if (twin) {
      twin.kind = 'tool';
      twin.words = [...new Set([...twin.words, ...words])].filter((word) => word !== twin.name);
      continue;
    }
    const source = allowedSource(tool);
    if (!source || source.startsWith('conda:')) continue;
    rows.push({
      name: tool.short,
      about: plainText(tool.description, LONGEST_ABOUT),
      systems: [],
      kind: 'tool',
      versions: {},
      words: words.filter((word) => word !== tool.short),
      repository: source.startsWith('aqua:') ? source.slice(5).split('/').slice(0, 2).join('/').toLowerCase() : undefined,
    });
  }
  return rows;
}
