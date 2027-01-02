// Works out what a conda-forge package brings along: which other packages, and which version of each.
//
// The installer has a real solver for this, which takes seconds per package. For 36,000 packages on five kinds of
// computer that is far too long, so this takes the newest of everything and only thinks again when two packages
// disagree. Whether it ends up with the same packages as the installer is checked by jobs/check-along.mjs.

import { compareVersions, readRequirement } from './conda-version.mjs';

const MOST_ROUNDS = 100;
const PATIENCE = 20;
const NO_LIMITS = [];

const INTEL = { version: '1', build: 'x86_64_v3' };
/** The version from 2024. Some packages ask for a macOS that is newer than the 13.0 that mise takes for granted. */
export const MACOS = '15.0';
/**
 * What the installer finds out about the computer itself, here for an ordinary one with a processor from 2013 or
 * later. Anything else, such as a graphics card, counts as missing.
 */
const COMPUTERS = {
  'linux-x64': { __unix: { version: '0' }, __linux: { version: '6.8' }, __glibc: { version: '2.39' }, __archspec: INTEL },
  'linux-arm64': { __unix: { version: '0' }, __linux: { version: '6.8' }, __glibc: { version: '2.39' }, __archspec: { version: '1', build: 'aarch64' } },
  'macos-x64': { __unix: { version: '0' }, __osx: { version: MACOS }, __archspec: INTEL },
  'macos-arm64': { __unix: { version: '0' }, __osx: { version: MACOS }, __archspec: { version: '1', build: 'm1' } },
  'windows-x64': { __win: { version: '10.0' }, __archspec: INTEL },
};

const isComputer = (need) => need.name.startsWith('__');

const NEED = /^([^\s=<>!~[]+)\s*([^[]*)(\[.*\])?$/;
const CONDITION = '[<>=!~]*[^\\s=<>!~,|]+';
const VERSION_AND_BUILD = new RegExp(`^(${CONDITION}(?:[,|]${CONDITION})*)(?:[\\s=]+(\\S+))?$`);

/** Splits "python >=3.10", "python_abi 3.14.* *_cp314" or "libgcc-ng ==16.2.0=*_10" into name, version and build. */
export function readNeed(text) {
  const [, name, rest, extra = ''] = NEED.exec(text.trim()) ?? [undefined, text.trim(), ''];
  const tight = rest.trim().replace(/\s*([,|])\s*/g, '$1').replace(/([<>=!~])\s+/g, '$1');
  const [, version = '*', build = '*'] = VERSION_AND_BUILD.exec(tight) ?? [];
  return {
    name,
    // With a build behind it, "=1.2" means that very version. Without one it also allows 1.2.3.
    version: build === '*' ? version : version.replace(/^=(?!=)/, ''),
    build: /[[,]\s*build="?([^"\],]+)/.exec(extra)?.[1] ?? build,
    number: /build_number="?([^"\],]+)/.exec(extra)?.[1],
  };
}

const escape = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** One entry of what a package needs, or of what it does not go together with. */
class Need {
  constructor(text) {
    this.text = text;
    Object.assign(this, readNeed(text));
  }

  /**
   * Gives a function that checks packages of this name. It is meant for going through a sorted list: most
   * neighbours in it are builds of the same version, so it remembers what it said about the last one.
   */
  check() {
    const { version, build, number } = this;
    const meets = version === '*' ? () => true : readRequirement(version);
    const pattern = build === '*' ? undefined : new RegExp(build.startsWith('^') ? build : `^${build.split('*').map(escape).join('.*')}$`);
    const counts = number && readRequirement(number);
    let last;
    let answer;
    return (record) => {
      if (record.version !== last) [last, answer] = [record.version, meets(record.version)];
      return answer && (!pattern || pattern.test(record.build)) && (!counts || counts(String(record.number)));
    };
  }
}

/** Builds with "track_features" are for special cases and come last. */
function compareNewest(a, b) {
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  return a.odd - b.odd || compareVersions(b.version, a.version);
}

/** All packages for one kind of computer. */
export class Shelf {
  #records = new Map();
  #newestFirst = new Map();
  #sorted = new Map();
  #newest = new Map();
  #allowed = new Map();
  #groups = new Map();
  #needs = new Map();
  #clashes = new Map();
  #computer;

  constructor(computer) {
    this.#computer = COMPUTERS[computer];
  }

  /** A record as this file works with it. The stamp is when it came out, the folder is where conda-forge keeps it. */
  read(record, stamp, folder) {
    return {
      name: record.name,
      version: record.version,
      build: record.build,
      folder,
      number: record.build_number ?? 0,
      size: record.size ?? 0,
      stamp,
      odd: record.track_features ? 1 : 0,
      needs: (record.depends ?? []).map((text) => this.#need(text)),
      limits: record.constrains?.length ? record.constrains.map((text) => this.#need(text)) : NO_LIMITS,
    };
  }

  /** Whether the computer itself has what a record asks of it. Its other packages are not looked at. */
  runs({ needs, limits }) {
    return needs.every((need) => !isComputer(need) || this.#computerHas(need))
      && limits.every((limit) => !(limit.name in this.#computer) || this.#computerHas(limit));
  }

  add(read) {
    const all = this.#records.get(read.name);
    if (all) all.push(read);
    else this.#records.set(read.name, [read]);
  }

  #need(text) {
    let need = this.#needs.get(text);
    if (!need) this.#needs.set(text, need = new Need(text));
    return need;
  }

  #byVersion(name) {
    let sorted = this.#newestFirst.get(name);
    if (!sorted) this.#newestFirst.set(name, sorted = [...(this.#records.get(name) ?? [])].sort((a, b) => compareVersions(b.version, a.version)));
    return sorted;
  }

  /** The packages of one name, the one to prefer first, in the same order that the installer uses. */
  #choices(name) {
    let sorted = this.#sorted.get(name);
    if (sorted) return sorted;
    sorted = [...this.#byVersion(name)].sort((a, b) => a.odd - b.odd || compareVersions(b.version, a.version) || b.number - a.number);
    for (let from = 0; from < sorted.length;) {
      const like = sorted[from];
      let to = from + 1;
      while (to < sorted.length && sorted[to].odd === like.odd && sorted[to].number === like.number && sorted[to].version === like.version) to++;
      if (to - from > 1) sorted.splice(from, to - from, ...this.#sortBuilds(sorted.slice(from, to)));
      from = to;
    }
    this.#sorted.set(name, sorted);
    return sorted;
  }

  /** Builds of one version differ in what they need, and the one that gets newer packages goes first. */
  #sortBuilds(builds) {
    const names = builds.map((record) => new Set(record.needs.map((need) => need.name)));
    const shared = [...names[0]].filter((name) => names.every((others) => others.has(name))).sort();
    const best = builds.map(() => new Map());
    const bestOf = (index, name) => {
      if (!best[index].has(name)) {
        const answers = builds[index].needs.filter((need) => need.name === name).map((need) => this.#newestFor(need)).filter(Boolean);
        best[index].set(name, answers.sort((a, b) => compareNewest(b, a))[0]);
      }
      return best[index].get(name);
    };
    return builds.map((record, index) => ({ record, index })).sort((a, b) => {
      for (const name of shared) {
        const order = compareNewest(bestOf(a.index, name), bestOf(b.index, name));
        if (order) return order;
      }
      return b.record.stamp - a.record.stamp;
    }).map(({ record }) => record);
  }

  /** The newest version that a need allows. */
  #newestFor(need) {
    if (!this.#newest.has(need)) this.#newest.set(need, this.#byVersion(need.name).find(need.check()));
    return this.#newest.get(need);
  }

  /** Whether the computer itself has what is asked for, such as a new enough macOS. */
  #computerHas(need) {
    const { version, build = '0' } = this.#computer[need.name] ?? {};
    return version !== undefined && need.check()({ version, build, number: 0 });
  }

  /** Which of the packages of that name a need allows: one bit for each, in the order of preference. */
  #bits(need) {
    let bits = this.#allowed.get(need);
    if (bits) return bits;
    const choices = this.#choices(need.name);
    const fits = need.check();
    bits = new Uint32Array(Math.ceil(choices.length / 32));
    for (let index = 0; index < choices.length; index++) if (fits(choices[index])) bits[index >>> 5] |= 1 << (index & 31);
    this.#allowed.set(need, bits);
    return bits;
  }

  /**
   * The packages of one name, grouped by what they ask of another name: which of its packages they allow, and
   * whether they need one at all or only refuse some.
   */
  #askers(name, about) {
    const key = `${name} ${about}`;
    let groups = this.#groups.get(key);
    if (groups) return groups;
    groups = new Map();
    const choices = this.#choices(name);
    for (const [index, record] of choices.entries()) {
      const needs = record.needs.filter((need) => need.name === about);
      const all = [...needs, ...record.limits.filter((limit) => limit.name === about)];
      if (!all.length) continue;
      const id = `${needs.length > 0} ${all.map((need) => need.text).join(' & ')}`;
      if (!groups.has(id)) groups.set(id, { needed: needs.length > 0, allows: all.map((need) => this.#bits(need)).reduce(both), who: [] });
      groups.get(id).who.push(index);
    }
    this.#groups.set(key, groups = [...groups.values()]);
    return groups;
  }

  /**
   * Every package that comes with this one, itself included. The list is empty when no set of packages fits
   * together, and there is no list at all when that could not be settled in the given number of rounds.
   */
  solve(name, version, rounds = MOST_ROUNDS) {
    const search = new Search({
      root: this.#need(version === undefined ? name : `${name} ==${version}`),
      choices: (one) => this.#choices(one),
      bits: (need) => this.#bits(need),
      runs: (record) => this.runs(record),
      askers: (one, about) => this.#askers(one, about),
      clashes: this.#clashes,
    });
    for (let round = 0; round < rounds; round++) {
      const answer = search.next();
      if (answer !== 'again') return answer;
    }
    return undefined;
  }
}

/**
 * Takes the best of everything, one package after the other. Earlier choices win, and later ones adapt. When that
 * leads nowhere it notes a clash: for some names, the packages that can never be picked together. Then it goes back
 * to where the clash can be avoided. If clashes keep coming, the names that cause them are settled first. All this
 * is close enough to what the installer's solver does to end up with the same packages.
 *
 * A clash is true whatever is being installed, so the shelf keeps all of them and later searches run into fewer.
 */
class Search {
  #shelf;
  #picked = new Map();
  #steps = [];
  /** What is asked of each name so far, and which of its packages that leaves. */
  #asked = new Map();
  /** Names that are needed, in the order they came up. Everything before "done" is picked. */
  #queue = [];
  #done = 0;
  #trouble = new Map();
  #rounds = 0;

  constructor(shelf) {
    this.#shelf = shelf;
    this.#asked.set(shelf.root.name, { left: shelf.bits(shelf.root), asks: [], needed: undefined });
    this.#queue.push(shelf.root.name);
  }

  /** All packages, or none when there is no answer, or "again" after a clash. */
  next() {
    for (let name = this.#nextName(); name !== undefined; name = this.#nextName()) {
      const rulings = (this.#shelf.clashes.get(name) ?? []).filter((clash) => this.#applies(clash, name));
      const left = rulings.reduce((bits, clash) => without(bits, clash.get(name)), this.#asked.get(name).left);
      const choices = this.#shelf.choices(name);
      const obstacles = { picked: new Set(), asked: new Set() };
      let index = nextIn(left, 0);
      while (index >= 0 && this.#isBlocked(choices[index], obstacles)) index = nextIn(left, index + 1);
      if (index < 0) return this.#learn(this.#explain(name, obstacles, rulings));
      this.#pick(name, index);
    }
    return [...this.#picked].map(([name, index]) => this.#shelf.choices(name)[index]);
  }

  #nextName() {
    while (this.#done < this.#queue.length && this.#picked.has(this.#queue[this.#done])) this.#done++;
    let best = this.#queue[this.#done];
    if (this.#rounds < PATIENCE || best === undefined) return best;
    const trouble = (name) => this.#trouble.get(name) ?? 0;
    for (const name of this.#trouble.keys()) {
      const about = this.#asked.get(name);
      if (about?.needed && !this.#picked.has(name) && trouble(name) > trouble(best) && count(about.left) < count(this.#asked.get(best).left)) best = name;
    }
    return best;
  }

  #applies(clash, name) {
    for (const [other, bits] of clash) if (other !== name && !(this.#picked.has(other) && has(bits, this.#picked.get(other)))) return false;
    return true;
  }

  #pick(name, index) {
    const step = { name, changes: [], queue: this.#queue.length, done: this.#done };
    this.#steps.push(step);
    this.#picked.set(name, index);
    const record = this.#shelf.choices(name)[index];
    for (const limit of record.limits) if (!isComputer(limit) && !this.#picked.has(limit.name)) this.#ask(limit, record, false, step);
    for (const need of record.needs) if (!isComputer(need) && !this.#picked.has(need.name)) this.#ask(need, record, true, step);
  }

  #ask(need, by, isNeeded, step) {
    const bits = this.#shelf.bits(need);
    const before = this.#asked.get(need.name);
    if (isNeeded && !before?.needed) this.#queue.push(need.name);
    else if (before && covers(bits, before.left)) return;
    step.changes.push([need.name, before]);
    this.#asked.set(need.name, {
      left: before ? both(before.left, bits) : bits,
      asks: before ? [...before.asks, { bits, by }] : [{ bits, by }],
      needed: before?.needed ?? (isNeeded ? by : undefined),
    });
  }

  #undo() {
    const { name, changes, queue, done } = this.#steps.pop();
    this.#picked.delete(name);
    this.#queue.length = queue;
    this.#done = done;
    for (const [other, before] of changes.reverse()) {
      if (before) this.#asked.set(other, before);
      else this.#asked.delete(other);
    }
  }

  /**
   * Whether something stops a package from being picked now, and what it is: something picked earlier does not go
   * with it, or nothing is left of something that it asks for.
   */
  #isBlocked(record, { picked, asked }) {
    if (!this.#shelf.runs(record)) return true;
    for (const limit of record.limits) {
      if (this.#picked.has(limit.name)) {
        if (!has(this.#shelf.bits(limit), this.#picked.get(limit.name))) return Boolean(picked.add(limit));
      } else if (this.#asked.get(limit.name)?.needed && !overlap(this.#asked.get(limit.name).left, this.#shelf.bits(limit))) return Boolean(asked.add(limit));
    }
    for (const need of record.needs) {
      if (isComputer(need)) continue;
      if (this.#picked.has(need.name)) {
        if (!has(this.#shelf.bits(need), this.#picked.get(need.name))) return Boolean(picked.add(need));
      } else if (!overlap(this.#asked.get(need.name)?.left ?? this.#shelf.bits(need), this.#shelf.bits(need))) return Boolean(asked.add(need));
    }
    return false;
  }

  /** Why nothing is left for a name, as the packages that rule out all of its choices together. */
  #explain(name, obstacles, rulings) {
    const clash = new Map();
    const blame = (guilty, bits) => clash.set(guilty, clash.has(guilty) ? both(clash.get(guilty), bits) : bits);
    const all = (one) => bitsFor(this.#shelf.choices(one).length, this.#shelf.choices(one).keys());
    const members = (one, groups) => bitsFor(this.#shelf.choices(one).length, groups.flatMap((group) => group.who));
    const blameAsks = (about, bits) => {
      let left = bits;
      for (const { bits: allowed, by } of this.#asked.get(about)?.asks ?? []) {
        const gone = without(left, allowed);
        if (!any(gone)) continue;
        blame(by.name, members(by.name, this.#shelf.askers(by.name, about).filter((group) => !overlap(group.allows, gone))));
        left = both(left, allowed);
      }
    };
    const blameNeed = (about) => {
      const by = this.#asked.get(about)?.needed;
      if (by) blame(by.name, members(by.name, this.#shelf.askers(by.name, about).filter((group) => group.needed)));
    };
    blameNeed(name);
    blameAsks(name, name === this.#shelf.root.name ? this.#shelf.bits(this.#shelf.root) : all(name));
    for (const clashed of rulings) for (const [other, bits] of clashed) if (other !== name) blame(other, bits);
    for (const need of obstacles.picked) blame(need.name, without(all(need.name), this.#shelf.bits(need)));
    for (const need of obstacles.asked) {
      blameNeed(need.name);
      blameAsks(need.name, this.#shelf.bits(need));
    }
    return clash;
  }

  #learn(clash) {
    if (!clash.size) return [];
    this.#rounds++;
    const { clashes } = this.#shelf;
    for (const name of clash.keys()) {
      if (!clashes.has(name)) clashes.set(name, []);
      clashes.get(name).push(clash);
      this.#trouble.set(name, (this.#trouble.get(name) ?? 0) + 1);
    }
    for (const [name, trouble] of this.#trouble) this.#trouble.set(name, trouble * 0.95);
    // Back to where all but one of them are picked, so the last one has to give way.
    let last;
    while (this.#steps.length) {
      const { name } = this.#steps.at(-1);
      if (clash.has(name) && last !== undefined) break;
      if (clash.has(name)) last = name;
      this.#undo();
    }
    return 'again';
  }
}

// Sets of packages, one bit for each. These run millions of times, hence the plain loops.

function bitsFor(length, positions) {
  const bits = new Uint32Array(Math.ceil(length / 32));
  for (const index of positions) bits[index >>> 5] |= 1 << (index & 31);
  return bits;
}

function both(a, b) {
  if (a === b) return a;
  const bits = new Uint32Array(a.length);
  for (let i = 0; i < a.length; i++) bits[i] = a[i] & b[i];
  return bits;
}

function without(a, b) {
  const bits = new Uint32Array(a.length);
  for (let i = 0; i < a.length; i++) bits[i] = a[i] & ~b[i];
  return bits;
}

function overlap(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] & b[i]) return true;
  return false;
}

function count(bits) {
  let sum = 0;
  for (const word of bits) for (let rest = word; rest; rest &= rest - 1) sum++;
  return sum;
}

const any = (bits) => overlap(bits, bits);
const has = (bits, index) => (bits[index >>> 5] >>> (index & 31)) & 1;

/** Whether all packages in the second set are in the first one too. */
function covers(a, b) {
  for (let i = 0; i < a.length; i++) if (b[i] & ~a[i]) return false;
  return true;
}

/** The first position from "start" on that is in the set, or -1. */
function nextIn(bits, start) {
  for (let i = start >>> 5; i < bits.length; i++) {
    const word = i === start >>> 5 ? bits[i] & (-1 << (start & 31)) : bits[i];
    if (word) return i * 32 + 31 - Math.clz32(word & -word);
  }
  return -1;
}
