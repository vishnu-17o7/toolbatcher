// Finds out under which names the vulnerability data knows the packages of conda-forge: the name in the registry of
// their language, and the repository that they are written in.

import { compareVersions } from './conda-version.mjs';
import { repositoryIn } from './repositories.mjs';
import { coreOf, isSameName, namesOf } from './tags.mjs';
import { nameIn, plainVersion } from './vulnerabilities.mjs';

/** Some addresses have the name in a registry in them, so nobody has to be asked. */
const IN_ADDRESS = [
  ['PyPI', /(?:pypi\.(?:io|org|python\.org)|pythonhosted\.org)\/packages\/(?:source|py2\.py3|py3|cp\d+)\/\w\/([\w.-]+)\//i],
  ['PyPI', /files\.pythonhosted\.org\/packages\/(?:[0-9a-f]+\/)+([\w.-]+?)-\d[^/]*$/i],
  ['npm', /registry\.(?:npmjs\.org|yarnpkg\.com)\/((?:@[\w.-]+\/)?[\w.-]+)\/-\//i],
  ['crates.io', /crates\.io\/(?:api\/v1\/)?crates\/([\w-]+)\//i],
  ['RubyGems', /rubygems\.org\/(?:downloads|gems)\/([\w.-]+?)-\d[^/]*\.gem$/i],
];

/** The registry and the name in an address, as [registry, name]. */
export function registryIn(address) {
  const plain = String(address).replace(/%40/g, '@').replace(/%2f/gi, '/');
  for (const [registry, pattern] of IN_ADDRESS) {
    const name = pattern.exec(plain)?.[1];
    if (name) return [registry, nameIn(registry, name)];
  }
  return undefined;
}

/** Everything that the channel itself says about where a package comes from, and what of it is about its source. */
const sourcesIn = (details) => [details?.source_url, details?.source_git_url].flat().filter(Boolean);
const addressesIn = (details) => [...sourcesIn(details), details?.dev_url, details?.home].flat().filter(Boolean);
const isRecipe = (repository) => repository.startsWith('conda-forge/');

/** The way to a repository as Go writes it, with its capital letters. */
const pathIn = (address) => /^(?:git\+)?https?:\/\/(?:www\.)?((?:github\.com|gitlab\.com|codeberg\.org)\/[^/?#]+\/[^/?#]+)/i.exec(String(address))?.[1].replace(/\.git$/, '');

/** Names that nobody could guess. */
const IN_REGISTRY = new Map([['pytorch', 'torch']]);

/** Packages that are a project under another name, with its versions, although nothing on conda-forge says so. */
export const SAME_VERSIONS = new Map([['nginx-module-njs', 'nginx/njs'], ['xorg-xvfb-server', 'gitlab.freedesktop.org/xorg/xserver']]);

/** The name in front of the version in the address of a source: ".../archive/tauri-cli-v2.9.0.tar.gz". */
const nameInTag = (address, version) => /\/(?:releases?-)?(?!(?:releases?|rel|ver|version|rust)[-_]v?$)([a-z][\w-]*?)[-_]v?$/i.exec(address.split(version)[0])?.[1].toLowerCase();

/** The names that a package could have in the registries of the languages that it is written in, the likeliest first. */
function candidatesFor(name, version, languages, addresses) {
  const paths = addresses.map(pathIn).filter(Boolean);
  const tagged = addresses.map((address) => nameInTag(address, version)).find(Boolean);
  // One repository can have many programs, and the version of one of them can be an old one of the whole project.
  const project = tagged && isSameName(tagged, name) ? undefined : paths[0]?.split('/').at(-1).toLowerCase();
  const names = [...new Set([IN_REGISTRY.get(name) ?? name, project])].filter(Boolean);
  const candidates = {
    Python: names.map((candidate) => ['PyPI', nameIn('PyPI', candidate)]),
    Go: paths.slice(0, 1).map((path) => ['Go', path]),
    Rust: [...new Set([tagged, ...names])].filter(Boolean).map((candidate) => ['crates.io', candidate]),
    Node: names.map((candidate) => ['npm', candidate]),
  };
  return Object.keys(candidates).filter((language) => languages.includes(language)).flatMap((language) => candidates[language]);
}

/** What R packages come from is not in the vulnerability data, and there are thousands of them. */
const isForR = (name) => name.startsWith('r-');

/** Whether one of these addresses is that of this very version. What the channel itself says can be about an older one. */
const isCurrent = (addresses, version) => version !== undefined && addresses.some((address) => address.includes(plainVersion(version)));

/** A question to the registries in one line, which is also the name of its answer. */
const written = ({ version, candidates }) => `${candidates.map((candidate) => candidate.join(' ')).join(', ')} ${version}`;

/**
 * Finds the origin of every package: { registry, name, repositories, from }, each as far as it is known. "packages" has
 * the version and the file of one build of each, and whether it needs Python. The recipes are only read, and the
 * registries only asked, when the channel does not say enough itself.
 */
export async function findOrigins(packages, details, recipes, registries) {
  const direct = new Map([...packages.keys()].map((name) => [name, addressesIn(details[name]).map(registryIn).find(Boolean)]));
  // An earlier run can remember more recipes than these. They stay out, or else the answers would depend on it.
  const unclear = new Map([...packages].filter(([name, { version, file }]) => file && !isForR(name) && !(direct.get(name) && isCurrent(sourcesIn(details[name]), version))).map(([name, { file }]) => [name, file]));
  await recipes.look([...unclear.values()].map((file) => [file, file]));

  const questions = new Map();
  const origins = new Map();
  for (const [name, { version, needsPython }] of packages) {
    const { from = [], in: languages = [] } = recipes.of(unclear.get(name)) ?? {};
    const addresses = [...from, ...addressesIn(details[name])];
    const known = direct.get(name) ?? from.map(registryIn).find(Boolean);
    const repositories = new Set(addresses.filter((address) => !registryIn(address)).map(repositoryIn));
    const origin = { known, version, from, said: sourcesIn(details[name]), repositories: [...repositories].filter((found) => found && !isRecipe(found)) };
    origins.set(name, origin);
    if (version === undefined || isForR(name) || (known && (known[0] !== 'PyPI' || known[1] === nameIn('PyPI', name)))) continue;
    // One recipe on conda-forge can make several packages, and then the address can be that of another one of them.
    const plain = plainVersion(version);
    const candidates = known ? [['PyPI', nameIn('PyPI', name)]] : candidatesFor(name, plain, needsPython ? ['Python', ...languages] : languages, addresses);
    if (!candidates.length) continue;
    const question = { version: plain, candidates };
    origin.question = written(question);
    questions.set(origin.question, question);
  }
  await registries.look(questions);
  for (const [name, { known, question, ...origin }] of origins) {
    const asked = registries.of(question) ?? [];
    const [registry, its] = asked.length ? asked : known ?? [];
    origins.set(name, { ...origin, ...(registry && { registry, name: its }) });
  }
  return origins;
}

const PACKED = /(?:[-_.](?:src|sources?|orig))?\.(?:tar(?:\.\w+)?|t[gbx]z2?|zip|gem|crate|git|7z)$/i;
/** What comes before a tag in the addresses of GitHub and GitLab. */
const BEFORE_TAG = new Set(['archive', 'download', 'tags', 'tarball']);
const isSame = (one, other) => compareVersions(one, other) === 0;

/**
 * Compares the version of a package with the one in the address of its source, such as ".../archive/v1.2.tar.gz" or
 * ".../wget-1.24.tar.gz". When they are the same, the reports about the repository mean this package by that number.
 *
 * Gives { product, skip } then: the name in front of the version, unless it is that of the whole project, and how many
 * numbers conda-forge puts before it. Version 37.1 of Protobuf is 7.37.1 there. Gives false when they are different,
 * and nothing when there is no version in the address.
 */
export function compareWithSource(version, repository, addresses, read) {
  const numbers = plainVersion(version).split('.');
  let others = false;
  for (const address of addresses) {
    const isThere = repositoryIn(address) === repository;
    const pieces = address.split(/[?#]/)[0].split('/').slice(3);
    // Somewhere else only a file with the name of the project says something: ".../v9.19/source/pgadmin4-9.19.tar.gz".
    const found = pieces.map((piece, place) => {
      const its = read(piece.replace(PACKED, ''));
      return isThere || (its?.isNamed && place === pieces.length - 1) ? its : undefined;
    });
    const isTag = (piece, place) => place === pieces.length - 1 || BEFORE_TAG.has(pieces[place - 1]);
    for (const skip of numbers.length > 2 ? [0, 1, 2] : [0]) {
      const own = numbers.slice(skip).join('.');
      // A folder such as "3" is in many addresses, so what is left of a version has to be in the name of a file or tag.
      const same = found.filter((one, place) => one && isSame(one.version, own) && (!skip || (own.length > 2 && isTag(one, place))));
      if (same.length) return { product: same.some(({ product }) => !product) ? undefined : same[0].product, skip };
    }
    others ||= isThere && found.some((one, place) => one && isTag(one, place));
  }
  return others ? false : undefined;
}

const meet = (one, other) => [...one].some((version) => other.has(version));

/** A place where projects are written, and not just a page about one. An owner on GitHub has no dot in its name. */
const isProject = (repository) => /^(?:[^./]+|(?:gitlab\.com|codeberg\.org)\/[^/]+)\/[^/]+$/.test(repository);

/** Go has a list of the problems in Go itself, too. */
const ITSELF = { 'golang/go': { registry: 'Go', name: 'stdlib' } };

/** What to look up for a tool that is known to be the project in a repository. */
export const wholeOf = (repository) => ({ ...ITSELF[repository], repository, part: { isSure: true } });

/** Whether two packages with the same version are made from the same thing. */
const isSameSource = (one, other) => (one.from.length ? one.from.some((address) => other.from.includes(address)) : !one.origin.registry)
  || (one.origin.registry !== undefined && one.origin.registry === other.origin.registry && one.origin.name === other.origin.name);

/**
 * Finds out which "part" of the reports about a repository is about each of the packages that come from it.
 *
 * It is certain for those with the same version in the address of their source, and for those that were written down
 * by hand. Next best is the name, and last that a package is made from the same thing as one of the others.
 */
function divide(repository, members, read, written) {
  const names = namesOf(repository);
  const cores = new Set(names.map(coreOf));
  const byName = new Set();
  for (const member of members) {
    const { name, version, from, said, origin } = member;
    // What the channel says can be about an older build, so it can only show that the versions are the same.
    const its = version === undefined ? undefined : compareWithSource(version, repository, from, read) ?? (compareWithSource(version, repository, said, read) || undefined);
    if (its) origin.part = { ...its, isSure: true };
    else if (written.has(name)) origin.part = { isSure: true };
    else if (its === undefined && cores.has(coreOf(name))) {
      byName.add(member);
      // The name alone is not enough for ranges of versions when there is something better to go by.
      origin.part = { isSure: !origin.registry };
    }
  }
  const isMain = ({ origin }) => origin.part && !origin.part.product && !origin.part.skip;
  // gradio-client sounds like Gradio, but has versions of its own.
  const isExact = ({ name }) => names.some((one) => isSameName(one, name));
  const main = members.filter((member) => isMain(member) && (!byName.has(member) || isExact(member)));
  for (const member of byName) if (!isExact(member) && main.length && !main.some((one) => meet(one.versions, member.versions))) delete member.origin.part;
  const leaders = members.filter(isMain);
  for (const member of members) {
    if (member.origin.part) continue;
    const { origin } = leaders.find((one) => meet(one.versions, member.versions) && isSameSource(member, one)) ?? {};
    if (origin) Object.assign(member.origin, { ...(origin.registry && !member.origin.registry && { registry: origin.registry, name: origin.name }), part: { ...origin.part } });
  }
  const hasProject = members.some(isExact);
  for (const { name, versions, origin } of members) {
    if (!origin.part) continue;
    // The tags in a report are those of everything in the repository. For whatever has its own ones there, or comes
    // along with the project under another name, the registry of its language knows better.
    const isAnother = hasProject && origin.registry !== 'Go' && ![name, origin.name ?? ''].some((one) => cores.has(coreOf(one)));
    if (origin.registry && (origin.part.product || isAnother)) {
      delete origin.part;
      continue;
    }
    origin.part.core = coreOf(origin.part.product ?? name);
    const others = members.filter((other) => !meet(other.versions, versions));
    if (others.length) origin.part.others = new Set(others.map((other) => other.name));
  }
}

/**
 * Chooses the "project" that every package belongs to, by which other lists know it, and the "repository" that there
 * are reports about, which is nearly always the same. A repository can hold many things with versions of their own, and
 * "4.0.0" of a small helper is not 4.0.0 of the project, so it also finds the "part" of the reports that counts.
 *
 * "versionsOf" gives all versions of a package that anybody gets now, and "written" has the repositories that were
 * written down by hand. Those are always right.
 */
export function chooseRepositories(origins, vulnerabilities, versionsOf, written) {
  const has = (repository) => vulnerabilities.readerOf(repository) !== undefined;
  const groups = new Map();
  for (const [name, { repositories, from, said, version, ...origin }] of origins) {
    const repository = [written.get(name) ?? repositories].flat().find(has);
    const project = written.get(name) ?? repositories.find(isProject) ?? repository;
    const chosen = { ...origin, ...(project && { project }), ...(repository && { repository }) };
    origins.set(name, chosen);
    if (!repository) continue;
    if (!groups.has(repository)) groups.set(repository, []);
    groups.get(repository).push({ name, version, from, said, versions: versionsOf(name), origin: chosen });
  }
  for (const [repository, members] of groups) {
    divide(repository, members, vulnerabilities.readerOf(repository), written);
    for (const { origin } of members) if (origin.part?.isSure && !origin.part.product && !origin.registry) Object.assign(origin, ITSELF[repository]);
  }
  return origins;
}
