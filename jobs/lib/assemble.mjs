// Puts the pieces together: what conda-forge has, what mise knows, what is popular, and what is vulnerable.
// Nothing here touches the network, so all of it can be tested with small made-up lists.

import { isToolId, isVersion, plainText } from '../../src/core/names.js';
import { COMPUTERS, DAY, SYSTEMS, computersOf } from '../../src/core/list.js';
import { commonVersion, newest } from './conda.mjs';
import { compareVersions, isTestRelease } from './conda-version.mjs';
import { allowedSource } from './mise.mjs';
import { onGitHub } from './repositories.mjs';
import { nameIn } from './vulnerabilities.mjs';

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

/** The newest version, when it is still too new to install. */
function waiting({ ready, versions }, vulnerabilities, origin) {
  const version = newest(versions.keys());
  if (version === undefined || isTestRelease(version) || compareVersions(version, ready) <= 0) return undefined;
  return { version, day: dayOf(versions.get(version)), problems: vulnerabilities.in(version, origin) };
}

/** One conda-forge package, or nothing when no computer can install it yet. "found" has it for each kind of computer. */
export function describePackage(name, found, details, vulnerabilities, oldEnough, origin) {
  const computers = COMPUTERS.filter((computer) => found[computer]?.ready !== undefined);
  if (!computers.length || !isToolId(`conda:${name}`)) return undefined;
  const entries = computers.map((computer) => found[computer]);
  const newestEntry = entries.reduce((a, b) => (b.stamp > a.stamp ? b : a));
  const isSame = new Set(entries.map(({ ready }) => ready)).size === 1;
  return {
    name,
    about: plainText(details?.summary, LONGEST_ABOUT),
    kind: kindOf(name, newestEntry.needsPython, details),
    hasScript: Boolean(details?.post_link || details?.pre_link),
    on: Object.fromEntries(computers.map((computer) => {
      const { ready, versions, along } = found[computer];
      return [computer, { version: ready, day: dayOf(versions.get(ready)), problems: vulnerabilities.in(ready, origin), newer: waiting(found[computer], vulnerabilities, origin), along }];
    })),
    shared: isSame ? undefined : commonVersion(entries, oldEnough),
    words: [],
  };
}

const RELEASE = /^\d+(\.\d+)*$/;

/** The same shape as what conda-forge has for each kind of computer, made from the versions that mise lists. */
export function foundInMise(versions, computers, oldEnough) {
  const known = new Map(versions.filter(({ version }) => RELEASE.test(version)).map(({ version, released }) => [version, released ?? 0]));
  const ready = newest([...known].filter(([, stamp]) => stamp <= oldEnough).map(([version]) => version));
  if (ready === undefined) return undefined;
  return Object.fromEntries(computers.map((computer) => [computer, { versions: known, ready }]));
}

const LINE_RULES = {
  major: { parts: 1, keep: () => true },
  minor: { parts: 2, keep: () => true },
  even: { parts: 1, keep: (line) => line % 2 === 0 },
  java: { parts: 1, keep: (line) => line === 8 || line === 11 || (line >= 17 && (line - 17) % 4 === 0) },
};

/** Lines such as Node 24 or Python 3.13, newest first, each with the newest release in it that is old enough. */
export function linesOf(versions, rule, oldEnough) {
  const { parts, keep } = LINE_RULES[rule];
  const lines = new Map();
  for (const [version, stamp] of versions) {
    if (stamp > oldEnough || isTestRelease(version)) continue;
    const pieces = version.split('.');
    const line = pieces.slice(0, parts).join('.');
    if (pieces.length < parts || !RELEASE.test(line) || !isVersion(line) || !keep(Number(line))) continue;
    const known = lines.get(line);
    const began = Math.min(known?.began ?? Infinity, stamp || Infinity);
    lines.set(line, !known || compareVersions(version, known.version) > 0 ? { line, version, stamp, began } : { ...known, began });
  }
  return newestLines(lines);
}

const newestLines = (lines) => [...lines.values()].sort((a, b) => compareVersions(b.line, a.line)).slice(0, MOST_LINES);

/** The lines of every kind of computer side by side. "inStore" are the ones that winget has a package for each. */
export function versionLines(found, vulnerabilities, origin, now, inStore = []) {
  const lines = new Map(inStore.map(({ line, on }) => [line, { line, began: Infinity, on: { ...on } }]));
  for (const computer of COMPUTERS) {
    for (const { line, version, stamp, began, along } of found[computer] ?? []) {
      if (!lines.has(line)) lines.set(line, { line, began, on: {} });
      const known = lines.get(line);
      known.began = Math.min(known.began, began);
      known.on[computer] = { version, day: dayOf(stamp), problems: vulnerabilities.in(version, origin), along };
    }
  }
  return newestLines(lines).map(({ line, began, on }) => ({ line, on, settled: now - began >= HALF_A_YEAR }));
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

/** What mise calls the registries of some languages. */
const REGISTRIES = { cargo: 'crates.io', gem: 'RubyGems', npm: 'npm', pipx: 'PyPI', pypi: 'PyPI' };

/** The conda-forge package that is the same program as one of mise's tools, if there is one. */
function twinOf(tool, words, packages, byName, byRepository) {
  for (const source of tool.backends) {
    const [kind, address] = [source.slice(0, source.indexOf(':')), source.slice(source.indexOf(':') + 1).toLowerCase()];
    if (kind === 'conda' && packages.has(address)) return packages.get(address);
    if (['aqua', 'github', 'ubi'].includes(kind)) {
      const relatives = byRepository.get(onGitHub(address)) ?? [];
      const twin = relatives.find((other) => words.includes(other.name)) ?? (relatives.length === 1 ? relatives[0] : undefined);
      if (twin) return twin;
    }
    const registered = REGISTRIES[kind] && byName.get(`${REGISTRIES[kind]} ${nameIn(REGISTRIES[kind], address)}`);
    if (registered) return registered;
  }
  const namesake = packages.get(tool.short);
  if (!namesake) return undefined;
  return tool.backends[0].startsWith('core:') || soundAlike(tool.description, namesake.about) ? namesake : undefined;
}

/** What mise makes itself runs everywhere, with this one exception. */
const CORE = { 'core:swift': ['linux', 'macos'] };
const FROM_AQUA = 'aqua:';

/** The tools that only mise knows: first those it has a short name for, then the rest of the aqua registry. */
function toolsOfMise(registry, aqua) {
  const entries = new Map(aqua.map((entry) => [entry.id.toLowerCase(), entry]));
  const named = [];
  for (const tool of registry) {
    if (!isToolId(tool.short) || tool.short.includes(':')) continue;
    const source = allowedSource(tool);
    const entry = source?.startsWith(FROM_AQUA) ? entries.get(source.slice(FROM_AQUA.length).toLowerCase()) : undefined;
    named.push({
      ...tool,
      id: tool.short,
      computers: entry?.computers ?? (source?.startsWith('core:') ? computersOf(CORE[source] ?? SYSTEMS) : []),
      repository: entry?.repository,
      words: [tool.short, ...(tool.aliases ?? []), ...(tool.bins ?? [])],
    });
    // Whatever mise has a short name for is not listed a second time under its long one.
    for (const backend of tool.backends) if (backend.startsWith(FROM_AQUA)) entries.delete(backend.slice(FROM_AQUA.length).toLowerCase());
  }
  const others = [...entries.values()].filter(({ id }) => isToolId(FROM_AQUA + id))
    .map(({ id, about, ...entry }) => ({ ...entry, id: FROM_AQUA + id, description: about, backends: [FROM_AQUA + id], words: [entry.short, ...entry.words] }));
  return [...named, ...others];
}

/**
 * Takes out what conda-forge has for some system but nobody can use there. In data/tools.json "skip" says why:
 *
 * "path": only conda itself finds the command, because it is in a folder that conda adds to the Path and mise does not.
 * "broken": the command does not start.
 * "there": the system has the same command, and uses its own.
 *
 * What mise or a store has under the same name can then fill the gap.
 */
export function leaveOut(found, popular) {
  for (const { id, skip = {} } of popular) for (const computer of computersOf(Object.keys(skip))) delete found.get(id.replace('conda:', ''))?.[computer];
}

/**
 * The tools that conda-forge does not have. A program that it does have becomes extra search words on that package
 * instead, so nothing shows up twice. Where conda-forge has no build of it for some computer, mise's own tool fills
 * the gap there.
 */
export function describeRegistry(registry, aqua, packages, originByName, popular) {
  const known = new Map();
  for (const tool of popular) {
    known.set(tool.id, undefined);
    for (const name of tool.same ?? []) known.set(name.replace(/^mise:/, ''), name.startsWith('mise:') ? packages.get(tool.id.replace('conda:', '')) : undefined);
  }
  const byRepository = new Map();
  const byName = new Map();
  for (const tool of packages.values()) {
    const { project, registry, name } = originByName.get(tool.name) ?? {};
    if (tool.kind === 'library') continue;
    if (registry && byName.get(`${registry} ${name}`)?.name !== name) byName.set(`${registry} ${name}`, tool);
    if (!project) continue;
    if (!byRepository.has(project)) byRepository.set(project, []);
    byRepository.get(project).push(tool);
  }

  const rows = [];
  for (const tool of toolsOfMise(registry, aqua)) {
    const words = [...new Set(tool.words)].filter((word) => isToolId(word));
    const twin = known.has(tool.id) ? known.get(tool.id) : twinOf(tool, words, packages, byName, byRepository);
    if (twin) {
      twin.kind = 'tool';
      twin.words = [...new Set([...twin.words, ...words])].filter((word) => word !== twin.name);
      for (const computer of tool.computers) twin.on[computer] ??= { id: tool.id };
    } else if (!known.has(tool.id) && tool.computers.length) {
      rows.push({
        name: tool.id.replace(FROM_AQUA, ''),
        id: tool.id,
        about: plainText(tool.description, LONGEST_ABOUT),
        kind: 'tool',
        on: Object.fromEntries(tool.computers.map((computer) => [computer, {}])),
        words: words.filter((word) => word !== tool.id),
        repository: tool.repository,
      });
    }
  }
  return rows;
}
