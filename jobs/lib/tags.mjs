// Reads how projects write their versions: "v2.45.1", "jq-1.7", "curl-8_5_0", "release/1.2" and "gdb-17.1".

/** Names that projects go by besides that of their repository. */
const OTHER_NAMES = { 'llvm/llvm-project': 'llvmorg', 'moby/moby': 'docker', 'python/cpython': 'python' };

/** What owners put behind their names when somebody else had the plain one: dart-lang, gleam-lang, project-zot. */
const shortOwner = (owner) => owner.replace(/-(?:lang|project|org|team|foundation|io)$/, '');

/** Nobody agrees on what to put between the parts of a name: large_image is large-image. */
export const isSameName = (one, other) => one.replace(/[-_.]/g, '') === other.replace(/[-_.]/g, '');

/** The names that a repository's project can go by: its own, with and without that of its owner, and the owner's. */
export function namesOf(repository) {
  const [project, owner = ''] = repository.split('/').reverse();
  const names = [`${owner}-${project}`, `${shortOwner(owner)}-${project}`, project, project.replace(/^lib/, ''), owner, shortOwner(owner), OTHER_NAMES[repository]];
  return [...new Set(names)].filter((name) => /[a-z]/.test(name ?? ''));
}

/** Remembers the answers of a function: some reports name hundreds of repositories, and all of them the same product. */
function remembering(find) {
  const known = new Map();
  return (question) => {
    if (!known.has(question)) known.set(question, find(question));
    return known.get(question);
  };
}

/** Names of packages and projects without what only says which part of a project they are, or for whom. */
export const coreOf = remembering((name) => name.toLowerCase()
  .replace(/\+\+/g, 'pp')
  .replace(/^(?:(?:python|r|perl|rb|xorg|rust|go|node)-|lib(?!-)|py(?!thon))+/, '')
  .replace(/(?:[-_.](?:cpp|cxx|c|py|python|js|dev|devel|static|shared|base|core|cli|tools?|bin|libs?|headers|server|client|common|src|project|portable|ng))+$/, '')
  .replace(/[-_.]/g, '').replace(/(?<=\D)\d+$/, ''));

/** Words that say that a version follows, and nothing about what it is a version of. */
const WORDS = '(?:releases?|rel(?:[-_]eng)?|version|ver|stable|tags?|v|r|n|b|p)';
const LEAD = new RegExp(`^(?:[-_/.@= ]*${WORDS}(?=[-_/.@ \\d]|v\\d))*[-_/.@= ]*`);
/** What can stand behind a version without making it another one. Git for Windows adds its own number there, and reports "na" for the first release. */
const TAIL = /[-_.](?:final|release|ga|rtm|next|na|windows\.\d+)$/;
/** MinIO and others name their versions after the moment when they were made: 2025-10-15T17-29-55Z. */
const TIME = /^(\d{4}-\d\d-\d\d)t(\d\d-\d\d-\d\d)z$/;
const COMMIT = /^(?=.*[a-f])[0-9a-f]{7,40}$|^\d{12,40}$/;

/** A pattern that finds a name at the start of a tag, however its parts are joined there. "lcms2.12" is version 2.12. */
function startsWith(name) {
  const joined = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join('[-_. ]?').replace(/c(?:xx|pp)$/, 'c(?:xx|pp)');
  return new RegExp(/\d$/.test(joined) ? `^(?:${joined}(?=[^a-z0-9.])|${joined.replace(/\d+$/, '')}(?=\\d+\\.\\d))` : `^${joined}(?=[^a-z]|v\\d)`);
}

/** A package goes by its whole name, or by what is left of it without the owner's: "cli-v1.2" is of bitwarden-cli. */
function shortNames(name, repository) {
  const [project, owner = ''] = repository.split('/').reverse();
  return [owner, shortOwner(owner), project].filter((first) => first && name.startsWith(`${first}-`)).map((first) => name.slice(first.length + 1)).filter((rest) => /^[a-z]/.test(rest));
}

/**
 * Reads the tags of one repository. What it gives has a "product" when the tag is about one of the packages that are
 * known to come from there and not about the whole project, and "isNamed" when the tag says whose version it is. Any
 * other name in front of a number is about something else: "chart-2.0".
 */
export function tagReader(repository, packages = []) {
  const own = [...namesOf(repository), ...shortNames(repository.split('/').at(-1), repository)];
  const isOwn = (name) => own.some((one) => isSameName(one, name));
  const others = packages.map((name) => name.toLowerCase()).filter((name) => !isOwn(name));
  const known = [
    ...others.map((name) => [name, name]),
    ...own.map((name) => [name]),
    ...others.flatMap((name) => shortNames(name, repository).map((short) => [short, name])),
  ];
  // The longest name first, so that "arrow-cpp-1.0" is not about "arrow".
  const patterns = known.sort(([a], [b]) => b.length - a.length).map(([name, product]) => [startsWith(name), product]);
  // The same tags are in the reports of a repository over and over again.
  return remembering((tag) => {
    let rest = tag.trim().toLowerCase();
    if (COMMIT.test(rest)) return undefined;
    rest = rest.replace(LEAD, '');
    const [pattern, product] = patterns.find(([name]) => name.test(rest)) ?? [];
    if (pattern) rest = rest.replace(pattern, '').replace(LEAD, '');
    if (!/^\d/.test(rest)) return undefined;
    rest = rest.replace(/\+.*$/, '').replace(TAIL, '').replace(TIME, '$1.$2');
    rest = rest.includes('.') ? rest.replaceAll('_', '.') : rest.replace(/(?<=\d)[-_](?=\d)/g, '.');
    return { version: rest, product, isNamed: Boolean(pattern) };
  });
}

/** Words that a report can add to the name of a project without meaning a part of it. */
const PLAIN_WORDS = /^(?:(?:open|source|library|framework|project|software)(?:-|$))+$/;

const ownerOf = (repository) => repository.split('/').at(-2);
const coresOf = remembering((repository) => new Set(namesOf(repository).map(coreOf)));
export const isNameOf = (product, repository) => coresOf(repository).has(coreOf(product));

/** "protobuf-java" and "apache-airflow-providers-git" are parts of their projects with versions of their own. */
function isPartOf(product, repository) {
  const project = repository.split('/').at(-1);
  const plain = [ownerOf(repository), shortOwner(ownerOf(repository))].reduce((rest, owner) => (rest.startsWith(`${owner}-`) ? rest.slice(owner.length + 1) : rest), product);
  return /^[-.]/.test(plain.slice(project.length)) && plain.startsWith(project) && !PLAIN_WORDS.test(plain.slice(project.length + 1));
}

const wordsIn = (text) => text.toLowerCase().split(/[^a-z0-9+]+/).filter(Boolean).map((word) => word.replace(/(?<=..)s$/, ''));

/**
 * Many reports name no product, but some of them begin with one: "Apache Airflow FAB provider: ..." is not about
 * Airflow, but about apache-airflow-providers-fab. Gives the other packages from the same repository that are meant.
 */
export function namedInTitle(title, repository, packages) {
  const words = wordsIn(/^([^:]{2,60}):\s/.exec(title)?.[1] ?? '');
  const own = new Set(namesOf(repository).flatMap(wordsIn));
  const others = words.filter((word) => !own.has(word) && !isNameOf(word, repository));
  if (others.length === words.length) return [];
  const found = packages.filter((name) => !isNameOf(name, repository)).map((name) => ({ name, count: wordsIn(name).filter((word) => others.includes(word)).length }));
  const most = Math.max(1, ...found.map(({ count }) => count));
  return found.filter(({ count }) => count === most).map(({ name }) => name);
}

/**
 * Whether a report that names a repository and a product means the project in that repository. The name can be quite
 * another one: "kerberos-5" is krb5. But a report about several repositories can have the product of one of them at
 * all of them, and some products are only a part of the project.
 */
export function isAbout(product, repository, repositories = []) {
  if (isNameOf(product, repository)) return true;
  if (isPartOf(product, repository)) return false;
  return !repositories.some((other) => ownerOf(other) !== ownerOf(repository) && isNameOf(product, other));
}
