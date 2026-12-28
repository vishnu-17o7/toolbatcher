// The shape of the package list. The job writes it and the page reads it, so both use this file.
//
// There can be 36,000 packages in the list, so each one is a short row rather than an object with names.

export const FORMAT = 1;
export const SYSTEMS = ['linux', 'macos', 'windows'];
export const KINDS = ['tool', 'python', 'library'];
export const DAY = 24 * 60 * 60 * 1000;

const HAS_SCRIPT = 32;

/** Vulnerabilities as they are stored: 0 is no data, 1 is checked with nothing known, a list names them. */
const packProblems = (problems) => (problems === undefined ? 0 : problems.length ? problems : 1);
const readProblems = (stored) => (stored === 1 ? [] : Array.isArray(stored) ? stored : undefined);

export const packSystems = (systems) => SYSTEMS.reduce((bits, name, i) => bits | (systems.includes(name) ? 1 << i : 0), 0);
export const readSystems = (bits) => SYSTEMS.filter((_, i) => bits & (1 << i));

/** One version for every system, or a list in the order of SYSTEMS when they differ. */
function packVersions(versions, systems) {
  const distinct = new Set(systems.map((system) => versions[system]));
  if (distinct.size === 1) return [...distinct][0] ?? 0;
  return SYSTEMS.map((system) => (systems.includes(system) ? versions[system] : 0));
}

function readVersions(stored, systems) {
  if (!stored) return {};
  return Object.fromEntries(systems.map((system) => [system, Array.isArray(stored) ? stored[SYSTEMS.indexOf(system)] || undefined : stored]));
}

const packNewer = (newer) => (newer ? [newer.version, newer.day, packProblems(newer.problems)] : 0);
const readNewer = (stored) => (stored ? { version: stored[0], day: stored[1], problems: readProblems(stored[2]) } : undefined);

function trim(row) {
  while (row.length && (row.at(-1) === 0 || row.at(-1) === undefined)) row.pop();
  return row.map((value) => value ?? 0);
}

export function packRow(tool) {
  const flags = packSystems(tool.systems) | (KINDS.indexOf(tool.kind) << 3) | (tool.hasScript ? HAS_SCRIPT : 0);
  return trim([
    tool.name,
    flags,
    packVersions(tool.versions, tool.systems),
    tool.day ?? 0,
    tool.about,
    packProblems(tool.problems),
    packNewer(tool.newer),
    tool.words?.length ? tool.words : 0,
    tool.shared ?? 0,
  ]);
}

export function readRow(row, prefix) {
  const [name, flags, stored = 0, day = 0, about = 0, problems = 0, newer = 0, words = 0, shared = 0] = row;
  const systems = readSystems(flags & 7);
  return {
    id: prefix + name,
    name,
    about: about || '',
    systems,
    kind: KINDS[(flags >> 3) & 3],
    hasScript: Boolean(flags & HAS_SCRIPT),
    versions: readVersions(stored, systems),
    day: day || undefined,
    problems: readProblems(problems),
    newer: readNewer(newer),
    words: words || [],
    shared: shared || (Array.isArray(stored) ? undefined : stored || undefined),
  };
}

/** A line of versions such as Node 22: the newest release in it that is old enough. */
export const packLine = (line) =>
  trim([line.line, packSystems(line.systems), packVersions(line.versions, line.systems), line.day ?? 0, packProblems(line.problems)]);

export function readLine([line, bits, stored = 0, day = 0, problems = 0]) {
  const systems = readSystems(bits);
  return { line, systems, versions: readVersions(stored, systems), day: day || undefined, problems: readProblems(problems) };
}

/** The popular tools have a small file of their own, so the page is useful before the big one arrives. */
export function packPopular(tool) {
  return trim([
    packSystems(tool.systems),
    packVersions(tool.versions, tool.systems),
    tool.day ?? 0,
    packProblems(tool.problems),
    packNewer(tool.newer),
    tool.shared ?? 0,
    tool.lines?.length ? tool.lines.map(packLine) : 0,
    tool.recommended ?? 0,
  ]);
}

export function readPopular([bits, stored = 0, day = 0, problems = 0, newer = 0, shared = 0, lines = 0, recommended = 0]) {
  const systems = readSystems(bits);
  return {
    systems,
    versions: readVersions(stored, systems),
    day: day || undefined,
    problems: readProblems(problems),
    newer: readNewer(newer),
    shared: shared || (Array.isArray(stored) ? undefined : stored || undefined),
    lines: (lines || []).map(readLine),
    recommended: recommended || undefined,
  };
}
