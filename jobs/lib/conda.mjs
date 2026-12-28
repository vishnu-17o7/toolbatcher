// Turns conda-forge's package files into one entry per package: which systems have it, which version a
// person gets there, and whether something newer is still waiting out its first days.

import { compareVersions, isTestRelease, satisfies } from './conda-version.mjs';

export const SYSTEMS = ['linux', 'macos', 'windows'];
export const DAY = 24 * 60 * 60 * 1000;

/** The package file for each system. Intel Macs and ARM Linux or Windows have files of their own. */
export const FILES = { 'noarch': SYSTEMS, 'linux-64': ['linux'], 'osx-arm64': ['macos'], 'win-64': ['windows'] };

const NEEDS = {
  __linux: ['linux'],
  __glibc: ['linux'],
  __osx: ['macos'],
  __unix: ['linux', 'macos'],
  __win: ['windows'],
};

/** The systems a record can be installed on, or none when it needs special hardware such as a GPU. */
export function systemsOf(record, systems) {
  let left = systems;
  for (const dependency of record.depends ?? []) {
    if (!dependency.startsWith('__')) continue;
    const name = dependency.split(/[\s=<>!~]/, 1)[0];
    if (name === '__cuda') return [];
    if (NEEDS[name]) left = left.filter((system) => NEEDS[name].includes(system));
  }
  return left;
}

/** Some old records give seconds instead of milliseconds, and some give nothing. */
function releasedAt(record) {
  const stamp = Number(record.timestamp) || 0;
  return stamp > 0 && stamp < 1e11 ? stamp * 1000 : stamp;
}

const needsPython = (record) => (record.depends ?? []).some((dependency) => /^python(_abi)?( |$)/.test(dependency));
/** What a record needs, as "name" or "name requirement". The build that some name as well is left out. */
const needsOf = (record) => (record.depends ?? [])
  .filter((dependency) => !dependency.startsWith('__'))
  .map((dependency) => dependency.trim().split(/\s+/, 2).join(' '));

/** The newest version, leaving test releases out unless there is nothing else. */
export function newest(versions) {
  let best;
  for (const version of versions) if (best === undefined || isNewer(version, best)) best = version;
  return best;
}

function isNewer(version, than) {
  const test = isTestRelease(version);
  if (test !== isTestRelease(than)) return !test;
  return compareVersions(version, than) > 0;
}

/**
 * Everything conda-forge has, one entry per package. For each system it remembers when every version first
 * appeared, and what the newest version that is old enough needs in order to be installed.
 */
export class Releases {
  packages = new Map();

  /** Versions that appeared after this moment are still waiting. */
  constructor(oldEnough) {
    this.oldEnough = oldEnough;
  }

  add(record, fileSystems) {
    if (typeof record.name !== 'string' || typeof record.version !== 'string') return;
    let entry = this.packages.get(record.name);
    if (!entry) {
      entry = { systems: {}, newestStamp: -1, needsPython: false };
      this.packages.set(record.name, entry);
    }
    const stamp = releasedAt(record);
    const works = systemsOf(record, fileSystems);
    for (const name of fileSystems) this.#addTo(entry, name, record, stamp, works.includes(name));
    if (stamp >= entry.newestStamp) {
      entry.newestStamp = stamp;
      entry.needsPython = needsPython(record);
    }
  }

  /**
   * mise takes the newest version it sees, and only then finds out whether that version runs on this system.
   * So "ready" counts every version, while "versions" and "builds" hold only what really works here.
   */
  #addTo(entry, name, record, stamp, works) {
    const system = (entry.systems[name] ??= { versions: new Map(), ready: undefined, builds: [] });
    if (works) {
      const first = system.versions.get(record.version);
      if (first === undefined || stamp < first) system.versions.set(record.version, stamp);
    }
    if (stamp > this.oldEnough) return;
    if (record.version === system.ready) {
      if (works) system.builds.push(needsOf(record));
    } else if (system.ready === undefined || isNewer(record.version, system.ready)) {
      system.ready = record.version;
      system.builds = works ? [needsOf(record)] : [];
    }
  }

  /**
   * Drops systems where a package cannot work: its newest version has no build for them, or something that
   * version needs does not exist there.
   */
  dropImpossible() {
    let dropped = 0;
    for (const name of SYSTEMS) {
      const answers = new Map();
      const has = (need) => {
        const [dependency, requirement] = need.split(' ');
        const system = this.packages.get(dependency)?.systems[name];
        if (system?.ready === undefined) return false;
        if (!requirement || satisfies(system.ready, requirement)) return true;
        let answer = answers.get(need);
        if (answer === undefined) {
          answer = [...system.versions.keys()].some((version) => satisfies(version, requirement));
          answers.set(need, answer);
        }
        return answer;
      };
      for (let changed = true; changed;) {
        changed = false;
        for (const entry of this.packages.values()) {
          const system = entry.systems[name];
          if (system?.ready === undefined || system.builds.some((needs) => needs.every(has))) continue;
          delete entry.systems[name];
          dropped++;
          changed = true;
        }
      }
    }
    return dropped;
  }
}

/** The newest version that every given system can install, once it is old enough. */
export function commonVersion(systems, oldEnough) {
  const [first, ...others] = systems;
  const shared = [...first.versions]
    .filter(([version, stamp]) => stamp <= oldEnough && others.every((other) => other.versions.get(version) <= oldEnough))
    .map(([version]) => version);
  return newest(shared);
}
