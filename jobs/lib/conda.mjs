// Turns conda-forge's package files into one entry per package, for one kind of computer: which version a person
// gets there, which others exist, and what comes along.

import { compareVersions, isTestRelease } from './conda-version.mjs';
import { Shelf } from './solve.mjs';

/** The package file for each kind of computer. Besides that, each of them uses the packages for everybody. */
export const FILES = { 'linux-x64': 'linux-64', 'macos-arm64': 'osx-arm64', 'windows-x64': 'win-64', 'linux-arm64': 'linux-aarch64', 'macos-x64': 'osx-64' };
export const FOR_EVERYBODY = 'noarch';

/** Some old records give seconds instead of milliseconds, and some give nothing. */
function releasedAt(record) {
  const stamp = Number(record.timestamp) || 0;
  return stamp > 0 && stamp < 1e11 ? stamp * 1000 : stamp;
}

const needsPython = (record) => (record.depends ?? []).some((dependency) => /^python(_abi)?( |$)/.test(dependency));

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
 * Everything conda-forge has for one kind of computer. For each package it remembers when every version first
 * appeared there, and which one a person gets: the newest one that is old enough.
 */
export class Releases {
  packages = new Map();

  /** Versions that appeared after this moment are still waiting. */
  constructor(computer, oldEnough) {
    this.folder = FILES[computer];
    this.oldEnough = oldEnough;
    this.shelf = new Shelf(computer);
  }

  /**
   * mise takes the newest version it sees, and only then finds out whether that version runs on this computer.
   * So "ready" counts every version, while "versions" holds only what really works here.
   */
  add(record) {
    if (typeof record.name !== 'string' || typeof record.version !== 'string') return;
    let entry = this.packages.get(record.name);
    if (!entry) this.packages.set(record.name, entry = { ready: undefined, versions: new Map(), stamp: -1, needsPython: false });
    const { versions } = entry;
    const stamp = releasedAt(record);
    const read = this.shelf.read(record, stamp, record.subdir === FOR_EVERYBODY ? FOR_EVERYBODY : this.folder);
    if (this.shelf.runs(read) && !(versions.get(record.version) <= stamp)) versions.set(record.version, stamp);
    if (stamp >= entry.stamp) Object.assign(entry, { stamp, needsPython: needsPython(record) });
    if (stamp > this.oldEnough) return;
    this.shelf.add(read);
    if (entry.ready === undefined || isNewer(record.version, entry.ready)) entry.ready = record.version;
  }
}

/** The newest version that every given computer can install, once it is old enough. */
export function commonVersion(parts, oldEnough) {
  const [first, ...others] = parts;
  const shared = [...first.versions]
    .filter(([version, stamp]) => stamp <= oldEnough && others.every((other) => other.versions.get(version) <= oldEnough))
    .map(([version]) => version);
  return newest(shared);
}
