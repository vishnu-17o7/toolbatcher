// The shape of the package list. The job writes it and the page reads it, so both use this file.
//
// There are more than 50,000 tools, packages and apps in the list, so each one is a short row rather than an object
// with names.

import { isFromStore } from './names.js';

export const FORMAT = 3;
export const SYSTEMS = ['linux', 'macos', 'windows'];
/** The kinds of computer that get versions of their own. For each system the usual kind comes first. */
export const COMPUTERS = ['linux-x64', 'macos-arm64', 'windows-x64', 'linux-arm64', 'macos-x64'];
export const KINDS = ['tool', 'python', 'library', 'app'];
export const DAY = 24 * 60 * 60 * 1000;

export const systemOf = (computer) => computer.slice(0, computer.indexOf('-'));
/** "windows" stands for all kinds of Windows computers. */
export const computersOf = (systems) => COMPUTERS.filter((computer) => systems.includes(systemOf(computer)));

/** The chips that somebody can have, the usual one first. Windows runs programs for Intel chips on ARM ones too. */
export const CHIPS = { linux: ['x64', 'arm64'], macos: ['arm64', 'x64'], windows: ['x64', 'arm64'] };
export const computerWith = (system, chip) => (system === 'windows' ? 'windows-x64' : `${system}-${chip}`);

const EVERY = (1 << COMPUTERS.length) - 1;
const KIND_AT = COMPUTERS.length;
const HAS_SCRIPT = 1 << (KIND_AT + 2);

/** Vulnerabilities as they are stored: 0 is no data, 1 is checked with nothing known, a list names them. */
const packProblems = (problems) => (problems === undefined ? 0 : problems.length ? problems : 1);
const readProblems = (stored) => (stored === 1 ? [] : Array.isArray(stored) ? stored : undefined);

const packNewer = (newer) => (newer ? [newer.version, newer.day, packProblems(newer.problems)] : 0);
const readNewer = (stored) => (stored ? { version: stored[0], day: stored[1], problems: readProblems(stored[2]) } : undefined);

function trim(row) {
  while (row.length && (row.at(-1) === 0 || row.at(-1) === undefined)) row.pop();
  return row.map((value) => value ?? 0);
}

/**
 * What each kind of computer gets: the version, when it came out, what is wrong with it, what is still waiting,
 * the name to install it by when that is another one there, and whether it is "hidden": older versions of winget do
 * not find it any more once it is there. Nearly always that is the same for all of them, so what most of them get is
 * stored once, and the exceptions behind it. Gives the bits for the computers that get anything, the facts, and the
 * exceptions.
 */
function packGets(on) {
  const groups = new Map();
  COMPUTERS.forEach((computer, i) => {
    if (!on[computer]) return;
    const { version, day, problems, newer, id, hidden } = on[computer];
    const facts = [version ?? 0, day ?? 0, packProblems(problems), packNewer(newer), id ?? 0, hidden ? 1 : 0];
    const key = JSON.stringify(facts);
    if (!groups.has(key)) groups.set(key, { facts, bits: 0, number: 0 });
    groups.get(key).bits |= 1 << i;
    groups.get(key).number++;
  });
  const [most, ...others] = [...groups.values()].sort((a, b) => b.number - a.number);
  return {
    bits: [...groups.values()].reduce((bits, group) => bits | group.bits, 0),
    facts: most?.facts ?? [0, 0, 0, 0, 0, 0],
    others: others.length ? others.map(({ bits, facts }) => trim([bits, ...facts])) : 0,
  };
}

const readFacts = ([version = 0, day = 0, problems = 0, newer = 0, id = 0, hidden = 0]) => ({ version: version || undefined, day: day || undefined, problems: readProblems(problems), newer: readNewer(newer), id: id || undefined, ...(hidden && { hidden: true }) });

function readGets(bits, facts, others) {
  const on = {};
  const put = (which, gets) => COMPUTERS.forEach((computer, i) => {
    if (which & (1 << i)) on[computer] = gets;
  });
  put(bits, readFacts(facts));
  for (const [which, ...exception] of others || []) put(which, readFacts(exception));
  return on;
}

/** The version that everybody can ask for, when it is the same one for all of them. Nobody can ask for one of an app. */
const oneVersion = (on) => {
  const versions = new Set(Object.values(on).filter(({ id }) => !isFromStore(id)).map(({ version }) => version));
  return versions.size === 1 ? [...versions][0] : undefined;
};

export function packRow(tool) {
  const { bits, facts: [version, day, problems, newer, id, hidden], others } = packGets(tool.on);
  const flags = bits | (KINDS.indexOf(tool.kind) << KIND_AT) | (tool.hasScript ? HAS_SCRIPT : 0);
  return trim([tool.name, flags, version, day, tool.about, problems, newer, tool.words?.length ? tool.words : 0, others, tool.shared ?? 0, id, hidden]);
}

export function readRow(row, prefix) {
  const [name, flags, version = 0, day = 0, about = 0, problems = 0, newer = 0, words = 0, others = 0, shared = 0, id = 0, hidden = 0] = row;
  const on = readGets(flags & EVERY, [version, day, problems, newer, id, hidden], others);
  return {
    id: prefix + name,
    name,
    about: about || '',
    kind: KINDS[(flags >> KIND_AT) & 3],
    hasScript: Boolean(flags & HAS_SCRIPT),
    on,
    words: words || [],
    shared: shared || oneVersion(on),
  };
}

/** An app has a name of its own in every place it comes from. In a link it goes by the first of them. */
const PLACES = ['windows-x64', ...COMPUTERS];

export function readApp(row) {
  const app = readRow(row, '');
  return { ...app, id: app.on[PLACES.find((computer) => app.on[computer])]?.id };
}

/** What comes along on each kind of computer: how many packages, how many MB, how many unchecked, and which bad ones. */
const packAlong = (on) => trim(COMPUTERS.map((computer) => on[computer]?.along ?? 0));
const readAlong = (on, stored) => Object.fromEntries(Object.entries(on).map(([computer, gets]) => {
  const along = stored?.[COMPUTERS.indexOf(computer)];
  return [computer, along ? { ...gets, along } : gets];
}));

/** A line of versions such as Node 22: the newest release in it that is old enough. */
function packLine({ line, on }) {
  const { bits, facts, others } = packGets(on);
  return trim([line, bits, facts, others, packAlong(on)]);
}

const readLine = ([line, bits, facts, others = 0, along = 0]) => ({ line, on: readAlong(readGets(bits, facts, others), along) });

/**
 * The popular tools have a small file of their own, so the page is useful before the big one arrives. Of those that do
 * not come from conda-forge, "twin" is what it has of them all the same.
 */
export function packPopular(tool) {
  const { bits, facts, others } = packGets(tool.on);
  return trim([bits, facts, others, packAlong(tool.on), tool.shared ?? 0, tool.lines?.length ? tool.lines.map(packLine) : 0, tool.recommended ?? 0, tool.twin ? packPopular(tool.twin) : 0]);
}

export function readPopular([bits, facts, others = 0, along = 0, shared = 0, lines = 0, recommended = 0, twin = 0]) {
  const on = readAlong(readGets(bits, facts, others), along);
  return { on, shared: shared || oneVersion(on), lines: (lines || []).map(readLine), recommended: recommended || undefined, ...(twin && { twin: readPopular(twin) }) };
}

/**
 * What a package brings along, as [packages, MB, unchecked, number of a set]. The bad ones are in two tables:
 * "parts" has every version that has known problems, and "sets" says which of them come together.
 */
export function readBrought(stored, { parts, sets }) {
  if (!stored) return undefined;
  const [count = 0, size = 0, unchecked = 0, set = 0] = stored;
  return { count, size, unchecked, bad: (sets[set] ?? []).map((part) => ({ name: parts[part][0], version: parts[part][1], problems: parts[part][2] })) };
}
