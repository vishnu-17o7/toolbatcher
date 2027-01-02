// Looks versions up in OSV, the open vulnerability database that `mise audit` uses too.
//
// A package can be found in two ways: by its name in the registry of its language, such as PyPI or crates.io, or by
// the repository that it is written in. Everything else gets "no data", which is not the same as safe, and the page
// says so.

import { compareVersions, keyOf } from './conda-version.mjs';
import { repositoryIn } from './repositories.mjs';
import { coreOf, isAbout, isNameOf, namedInTitle, tagReader } from './tags.mjs';
import { filesInZip } from './zip.mjs';

/** Names that a registry takes for the same are written the same here. Go's own library and its tools come together. */
export function nameIn(registry, name) {
  if (registry === 'PyPI') return name.toLowerCase().replace(/[-_.]+/g, '-');
  return registry === 'Go' && name === 'toolchain' ? 'stdlib' : name;
}

/** The version as everybody else writes it. conda has "1!" before some, so that they are newer than older ones. */
export const plainVersion = (version) => version.replace(/^\d+!/, '').replace(/_$/, '');

/** One name per problem: the CVE number where there is one, and GitHub's where there is not. */
function idOf(entry) {
  const ids = [entry.id, ...(entry.aliases ?? [])];
  return ids.find((id) => /^CVE-\d/.test(id)) ?? ids.find((id) => /^GHSA-/.test(id)) ?? entry.id;
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9:._-]{2,60}$/;

/** Whether the events of a registry's range leave a version affected. */
function inEvents(version, events) {
  let affected = false;
  const sorted = events
    .map((event) => ({ at: event.introduced ?? event.fixed ?? event.last_affected, event }))
    .filter(({ at }) => at !== undefined)
    .sort((a, b) => compareVersions(a.at, b.at));
  for (const { at, event } of sorted) {
    if (event.introduced !== undefined && (at === '0' || compareVersions(version, at) >= 0)) affected = true;
    if (event.fixed !== undefined && compareVersions(version, at) >= 0) affected = false;
    if (event.last_affected !== undefined && compareVersions(version, at) > 0) affected = false;
  }
  return affected;
}

/** Go and Rust write test versions as 1.2.3-rc.1. What came before 1.2.3 is no concern here: nobody gets a test version. */
const withoutTests = (events) => events.map((event) => Object.fromEntries(Object.entries(event).map(([kind, at]) => {
  const plain = String(at).replace(/[-+].*$/, '');
  return [kind === 'last_affected' && plain !== at ? 'fixed' : kind, plain];
})));

const isBeyond = (version, { to, including }) => {
  const order = compareVersions(version, to);
  return order > 0 || (order === 0 && !including);
};
const inPair = (version, pair) => (pair.from === undefined || compareVersions(version, pair.from) >= 0) && !isBeyond(version, pair);

/**
 * Whether a report says itself that this version is a later one, although it is in its list of tags. Such lists are
 * made from the history of a repository, and what was repaired on a side branch looks as if it never was. Other
 * numbers than those of the tags say nothing: llama.cpp goes from b5288 to b5289, and some reports about it say 0.4.0.
 */
const isLater = (version, said) => said.length > 0 && said.every((pair) => isBeyond(version, pair)) && said.some(({ to }) => Number.parseInt(to, 10) === Number.parseInt(version, 10));

/**
 * Go's own list repeats the reports of others before anybody has looked at them, and then often lacks the version with
 * the repair. So what the Go team has reviewed counts first, then what others say, and a draft only when it names an end.
 */
function settled(problems) {
  const best = new Map();
  for (const { id, rank } of problems) best.set(id, Math.min(rank, best.get(id) ?? DRAFT));
  return problems.filter(({ id, rank, ranges }) => rank === best.get(id) && (rank < DRAFT || ranges.some((events) => events.some((event) => event.introduced === undefined))));
}
const DRAFT = 2;
const rankOf = ({ id, database_specific: { review_status: status } = {} }) => (id.startsWith('GO-') ? (status === 'UNREVIEWED' ? DRAFT : 0) : 1);

/** Go's name for something between two releases: 1.11.0-rc.1.0.20260512123500-2a09fd62c238. */
const BETWEEN = /\d{14}-[0-9a-f]{12}$/;

/**
 * Go's list writes down twice which versions are bad when a project does not number them the way Go wants it. The
 * second way is the right one then, unless it does not say where the problem ends. An end between two releases does
 * not say which release has the repair, so such a range is left out.
 */
function rangesOf({ ranges = [], ecosystem_specific: { custom_ranges: custom = [] } = {} }) {
  const hasEnd = custom.some(({ events }) => events.some((event) => event.introduced === undefined));
  return (hasEnd ? custom : ranges).filter(({ type }) => type !== 'GIT').map(({ events }) => events)
    .filter((events) => !events.some(({ fixed }) => BETWEEN.test(fixed ?? '')));
}

/** Those who hand on the work of others. Their versions are of what they make out of it. */
const DOWNSTREAM = new Set(['amazon', 'apple', 'canonical', 'debian', 'fedoraproject', 'ibm', 'netapp', 'novell', 'opensuse', 'redhat', 'siemens', 'suse']);

/**
 * The versions that a report names in words, in pairs of the first bad one and the first good or last bad one. What
 * was only picked out of a description counts when there is nothing better.
 */
function pairsIn(ranges, read) {
  const pairs = [];
  for (const { cpe, range: events, source } of ranges.flatMap((range) => range.database_specific?.extracted_events ?? [])) {
    const [, , , vendor, product] = cpe?.split(/(?<!\\):/) ?? [];
    if (DOWNSTREAM.has(vendor) || events?.length !== 2) continue;
    const start = events[0].introduced;
    const end = events[1].fixed ?? events[1].last_affected;
    if (start === undefined || end === undefined) continue;
    const [from, to] = [start === '0' ? {} : read(start), read(end)];
    if (from && to) pairs.push({ from: from.version, to: to.version, including: events[1].fixed === undefined, product: product?.replaceAll('\\', '').replace(/[_/]/g, '-'), isGuess: source === 'DESCRIPTION' });
  }
  const better = pairs.filter(({ isGuess }) => !isGuess);
  return better.length ? better : pairs;
}

/** Whether a report names the change that repaired it. Then the list of tags is made from that, and better than its words. */
const hasRepair = (ranges) => ranges.some((range) => range.database_specific?.extracted_events?.some(({ source }) => /COMMIT|TAG/.test(source)));

/**
 * What a report says about one of the repositories in it: the versions in its list of tags, or else the pairs of
 * versions that it names in words. "parts" is there when it is only about some of the packages that come from the
 * repository, and "isNamed" when it says the name of the project or of a part. Gives nothing when it means something
 * else.
 */
function readReport(title, affected, repository, ranges, { read, packages, cores }) {
  const partIn = (product) => (product && !isNameOf(product, repository) && cores.has(coreOf(product)) ? coreOf(product) : undefined);
  const pairs = pairsIn(ranges.get(repository), read);
  const products = pairs.map(({ product }) => product);
  if (affected.package?.ecosystem === 'OSS-Fuzz') products.push(affected.package.name);
  const named = products.filter(Boolean);
  const meant = named.filter((product) => partIn(product) || isAbout(product, repository, [...ranges.keys()]));
  if (named.length && !meant.length) return undefined;
  const parts = new Set(meant.length ? meant.map(partIn) : namedInTitle(title, repository, packages).map(coreOf));
  const only = parts.size === 1 ? [...parts][0] : undefined;
  // A report about several repositories has one list with the tags of all of them, so there only the pairs help.
  const versions = new Map();
  for (const { version, product } of ranges.size > 1 ? [] : (affected.versions ?? []).map(read).filter(Boolean)) {
    if (!versions.has(product)) versions.set(product, new Set());
    versions.get(product).add(keyOf(version));
  }
  return {
    versions,
    said: hasRepair(ranges.get(repository)) ? [] : pairs,
    pairs: versions.size ? [] : pairs.filter(({ product }) => !product || meant.includes(product)).map((pair) => ({ ...pair, part: pair.product ? partIn(pair.product) : only })),
    ...(parts.size && !parts.has(undefined) && { parts }),
    isNamed: meant.some((product) => partIn(product) || isNameOf(product, repository)),
  };
}

export class Vulnerabilities {
  #byName = new Map();
  #byRepository = new Map();
  #answers = new Map();
  #sameAs = new Map();
  #listedFor = new Map();

  /** The names of the problem that this id stands for, so that nobody counts it twice. */
  #remember(entry) {
    const id = idOf(entry);
    for (const other of [entry.id, ...(entry.aliases ?? [])]) if (other !== id) this.#sameAs.set(other, id);
    return id;
  }

  /** Reads what OSV has about the packages of one registry, keeping only the wanted names. */
  addRegistry(registry, zip, wanted) {
    let count = 0;
    const isStrict = registry === 'Go' || registry === 'crates.io';
    const names = new Set([...wanted].map((name) => familyOf(registry, name)));
    for (const file of filesInZip(zip)) {
      const entry = JSON.parse(file.toString('utf8'));
      count++;
      if (entry.withdrawn) continue;
      for (const affected of entry.affected ?? []) {
        // Reports that a package is no longer looked after are in here too.
        if (affected.package?.ecosystem !== registry || affected.database_specific?.informational) continue;
        const name = nameIn(registry, affected.package.name);
        const id = idOf(entry);
        if (!this.#listedFor.has(id)) this.#listedFor.set(id, new Set());
        this.#listedFor.get(id).add(`${registry} ${familyOf(registry, name)}`);
        if (!names.has(familyOf(registry, name))) continue;
        const ranges = rangesOf(affected);
        if (!ranges.length && !affected.versions?.length) continue;
        this.#remember(entry);
        const key = `${registry} ${name}`;
        if (!this.#byName.has(key)) this.#byName.set(key, []);
        this.#byName.get(key).push({ id, versions: new Set(affected.versions ?? []), ranges: isStrict ? ranges.map(withoutTests) : ranges, rank: rankOf(entry) });
      }
    }
    if (registry === 'Go') for (const [key, problems] of this.#byName) if (key.startsWith('Go ')) this.#byName.set(key, settled(problems));
    return count;
  }

  /** Takes in what a registry answered itself: the ids of the problems for each "name version" that was asked about. */
  addAnswers(registry, answers) {
    for (const [asked, ids] of answers) this.#answers.set(`${registry} ${asked}`, ids);
  }

  /** Reads OSV's reports about repositories. "wanted" has the names of the packages that come from each one. */
  addRepositories(zip, wanted) {
    let count = 0;
    for (const file of filesInZip(zip)) {
      const entry = JSON.parse(file.toString('utf8'));
      count++;
      for (const affected of entry.affected ?? []) {
        const ranges = Map.groupBy(affected.ranges ?? [], ({ repo }) => repositoryIn(repo));
        for (const repository of ranges.keys()) {
          if (!wanted.has(repository)) continue;
          if (!this.#byRepository.has(repository)) {
            const packages = [...wanted.get(repository)];
            this.#byRepository.set(repository, { read: tagReader(repository, packages), packages, cores: new Set(packages.map(coreOf)), reports: [] });
          }
          const its = this.#byRepository.get(repository);
          const report = entry.withdrawn ? undefined : readReport(entry.summary, affected, repository, ranges, its);
          if (report) its.reports.push({ id: this.#remember(entry), ...report });
        }
      }
    }
    return count;
  }

  /** Reads the tags of a repository. There is only something to read them with when there are reports about it. */
  readerOf(repository) {
    return this.#byRepository.get(repository)?.read;
  }

  /** The name that a problem has here. The same one can have several. */
  nameOf(id) {
    return this.#sameAs.get(id) ?? id;
  }

  /**
   * undefined when there is no data about this package, otherwise the ids of the known vulnerabilities in this version,
   * which can be an empty list. The registry of its language is asked for the name, and the reports about the repository
   * are read when there is a "part" that says which of them are about this package, as origins.mjs finds out.
   */
  in(condaVersion, { registry, name, repository, part } = {}) {
    const version = plainVersion(condaVersion);
    const ids = new Set();
    let checked = false;
    let decided = [];
    const answer = this.#answers.get(`${registry} ${name} ${version}`);
    if (answer) {
      checked = true;
      for (const id of answer) ids.add(this.nameOf(id));
    } else if (registry && registry !== 'npm') {
      checked = true;
      const its = registry === 'Go' ? moduleOf(name, version) : name;
      const problems = this.#byName.get(`${registry} ${its}`) ?? [];
      for (const { id, versions, ranges } of problems) if (versions.has(version) || ranges.some((events) => inEvents(version, events))) ids.add(id);
      decided = problems.map(({ id }) => id);
    }
    /**
     * Whether a registry has said already which packages have this problem, which is more exact than a repository: this
     * very package, or only other ones. Then the report has to say the name of the project to count.
     */
    const isSettled = ({ id, isNamed }) => {
      const names = registry && this.#listedFor.get(id);
      return Boolean(names) && (decided.includes(id) || !(isNamed || names.has(`${registry} ${familyOf(registry, name)}`)));
    };
    if (part && this.#byRepository.has(repository)) {
      checked = true;
      const its = version.split('.').slice(part.skip).join('.');
      const key = keyOf(its);
      const isOwnTag = (product) => (part.product ? product === part.product : !part.others?.has(product));
      const isOwnPair = (pair) => (part.product || pair.part ? pair.part === part.core : true);
      for (const report of this.#byRepository.get(repository).reports) {
        if (ids.has(report.id) || (report.parts && !report.parts.has(part.core)) || isSettled(report)) continue;
        if (([...report.versions].some(([product, keys]) => isOwnTag(product) && keys.has(key)) && !isLater(its, report.said))
          || (part.isSure && report.pairs.some((pair) => isOwnPair(pair) && inPair(its, pair)))) ids.add(report.id);
      }
    }
    return checked ? [...ids].filter((id) => SAFE_ID.test(id)).sort() : undefined;
  }
}

/** Go puts the first number of a version into the name, from 2 on: github.com/cli/cli/v2. */
const familyOf = (registry, name) => (registry === 'Go' ? name.replace(/\/v\d+$/, '') : name);

/** The name that a version of a Go program has, going by the name of another version of it. */
function moduleOf(name, version) {
  const [base, major] = [familyOf('Go', name), Number.parseInt(version, 10)];
  if (base === name) return name;
  return major >= 2 ? `${base}/v${major}` : base;
}
