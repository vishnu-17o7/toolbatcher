// Joins what winget, Homebrew and Flathub have into one list of apps. It finds out which app on Windows, on a Mac and
// on Linux is the same one, so that everybody gets their own line for it.
//
// Two are the same when they have the same name and belong to the same website or project. One of the two is not
// enough: a company has several apps, and there are apps of the same name from different people.

import { STORES, plainText } from '../../src/core/names.js';
import { compareVersions } from './conda-version.mjs';
import { repositoryIn } from './repositories.mjs';

/** Sites that host projects of many people. There the project counts, not the site. */
const HOSTS = new Set(['github.com', 'gitlab.com', 'codeberg.org', 'bitbucket.org', 'gitee.com']);
/** Servers that many people keep their pages or downloads on. There the whole name says whose it is. */
const SHARED = new Set([
  'amazonaws.com', 'cloudfront.net', 'azureedge.net', 'azurefd.net', 'windows.net', 'azurewebsites.net', 'googleapis.com', 'google.com', 'akamaized.net', 'fastly.net',
  'digitaloceanspaces.com', 'r2.dev', 'workers.dev', 'pages.dev', 'backblazeb2.com', 'jsdelivr.net', 'b-cdn.net', 'myqcloud.com', 'aliyuncs.com', 'volces.com', 'exo.io',
  'netlify.app', 'vercel.app', 'web.app', 'herokuapp.com', 'fly.dev', 'github.io', 'gitlab.io', 'wordpress.com', 'blogspot.com', 'weebly.com', 'itch.io', 'readthedocs.io', 'bintray.com',
]);
/** Domains such as example.co.uk, where the name of the owner is one step further left. */
const TWO_PART = /^(?:co|com|org|net|ac|edu|gov|or|ne)\.[a-z]{2}$/;

/** Who an address belongs to: "zed.dev" or "github.com/zed-industries/zed". */
export function siteOf(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const [first, second] = url.pathname.toLowerCase().split('/').filter(Boolean);
  if (HOSTS.has(host)) return second && `${host}/${first}/${second.replace(/\.git$/, '')}`;
  if (host === 'raw.githubusercontent.com') return second && `github.com/${first}/${second}`;
  const parts = host.split('.');
  const domain = parts.slice(TWO_PART.test(parts.slice(-2).join('.')) ? -3 : -2).join('.');
  if (domain === 'sourceforge.net' || domain === 'sourceforge.io') {
    const project = parts.length > 2 && !['downloads', 'prdownloads', 'master'].includes(parts.at(-3)) ? parts.at(-3) : ['projects', 'project', 'p'].includes(first) && second;
    return project ? `${project}.sourceforge.net` : undefined;
  }
  if (!SHARED.has(domain)) return domain;
  return domain === 'github.io' && first ? `${host}/${first}` : host;
}

const COMPANY = /[\s,.]+(?:inc|ltd|llc|gmbh|corporation|corp|co|s\.?r\.?o|a\.?s|limited|software|technologies|team|foundation|contributors|project)\b\.?/giu;
/** Words that one registry adds to a name and another one does not. */
const EXTRA = /(?:for(?:windows|macosx?|osx|mac|linux|pc|desktop)|desktopapp|desktop|client|browser|editor|ide|app|studio|edition|community|stable|free|launcher|player|\d)+$/;
const lettersOf = (text) => text.replace(/[^\p{L}\p{N}]+/gu, '');

/** A name without what people write in different ways: brackets, signs, versions and bits. The letters of every script stay. */
const keyOf = (name) => lettersOf(name.normalize('NFKC').toLowerCase()
  .replace(/\([^)]*\)/g, ' ').replaceAll('&', ' and ').replaceAll('+', ' plus ')
  .replace(/\s+v?\d+(?:\.\d+)+.*$/, '')
  .replace(/\b(?:32|64)[- ]?bit\b|\b(?:x64|x86|amd64)\b/g, ' '));

/**
 * All keys that an app can be found by. "full" are its names. "short" are the same without words such as "desktop"
 * or "client". Two short ones prove nothing: Parallels Desktop is not the same as Parallels Client.
 */
export function keysOf({ names, publisher = '' }) {
  const company = publisher.replace(/<[^>]*>/g, '').replace(COMPANY, '').trim().toLowerCase();
  const starts = [...new Set([company, company.split(/\s/)[0]])].filter((start) => start.length > 1);
  const full = new Set();
  for (const name of names) {
    full.add(keyOf(name));
    for (const start of starts) full.add(keyOf(name.toLowerCase().startsWith(`${start} `) ? name.slice(start.length + 1) : `${start} ${name}`));
  }
  full.delete('');
  const short = new Set([...full].map((key) => key.replace(EXTRA, '')).filter((key) => key.length > 2 && !full.has(key)));
  return { full, short };
}

export const sitesOf = ({ sites }) => new Set(sites.map((address) => address && siteOf(address)).filter(Boolean));

/** Test versions and special forms of an app that also comes in its usual form, and old versions that are still there. */
const SPECIAL = /(?:^|[.-])(?:eap|beta|nightly|insiders?|preview|pre-?release|playtest|canary|ptb|dev|alpha|rc|edge|legacy|msix|msi|exe|appx|arm64|x86|x64|32-bit|portable|slim|lite|lts|esr|store|machine|user|unstable|[a-z]{2}-[a-z]{2})(?=$|[.-])/i;
const NUMBER = /[.-]\d+(?=$|[.-])/g;
const withoutOwner = (id) => id.slice(id.indexOf(':') + 1).replace(/^[^.]*/, '');
const oddness = ({ id }) => (SPECIAL.test(withoutOwner(id)) ? 2 : 0) + (withoutOwner(id).search(NUMBER) >= 0 ? 1 : 0);
/** "MITMediaLab.Scratch" for both MITMediaLab.Scratch.2 and MITMediaLab.Scratch.3. */
const stemOf = ({ id }) => id.replace(NUMBER, '');

const isSameVersion = (a, b) => Boolean(a.version && b.version) && compareVersions(a.version, b.version) === 0;
const byVersion = (a, b) => compareVersions(b.version ?? '0', a.version ?? '0');
const byName = (a, b) => a.id.length - b.id.length || (a.id < b.id ? -1 : 1);

/**
 * Every package that may be this app, the best one first: the same version, the same name before nearly the same one,
 * the usual form before special ones, the newest and the shortest name.
 */
function ranked(app, closeness) {
  const all = [...closeness.keys()];
  const isPartOf = (one) => all.some(({ id }) => one.id.startsWith(`${id}.`));
  const byForm = (a, b) => oddness(a) - oddness(b) || isPartOf(a) - isPartOf(b);
  all.sort((a, b) => isSameVersion(app, b) - isSameVersion(app, a)
    || Math.min(closeness.get(b), SAME) - Math.min(closeness.get(a), SAME) || byForm(a, b) || byVersion(a, b) || byName(a, b));
  if (!all.length || isSameVersion(app, all[0])) return all;
  // An app with a package for each big version: "Scratch 3" is only nearly the same name, and still the right one.
  const newest = all.filter((one) => stemOf(one) === stemOf(all[0]) && !byForm(one, all[0])).sort(byVersion)[0];
  return [newest, ...all.filter((one) => one !== newest)];
}

/** How well two names agree: both are called the same, one is named like the other's id, or they nearly agree. */
const [CLOSE, SAME, CALLED_THE_SAME] = [1, 2, 3];

/** Which app of the second list belongs to which one of the first. Each of them belongs to one at most. */
export function pairUp(firsts, seconds) {
  const index = { full: new Map(), short: new Map() };
  const byId = new Map(seconds.map((app) => [app.id, app]));
  const each = (app, see) => {
    const sites = sitesOf(app);
    for (const [kind, keys] of Object.entries(keysOf(app))) for (const key of keys) for (const site of sites) see(kind, `${key} ${site}`);
  };
  for (const app of seconds) each(app, (kind, key) => {
    if (!index[kind].has(key)) index[kind].set(key, new Set());
    index[kind].get(key).add(app);
  });

  const choices = new Map();
  for (const app of firsts) {
    const closeness = new Map();
    const see = (others, how) => {
      for (const other of others ?? []) {
        // Where "Xmind.Xmind.8" is found, "Xmind.Xmind" is the one that people get today.
        for (const one of [other, byId.get(stemOf(other))]) if (one) closeness.set(one, Math.max(closeness.get(one) ?? 0, how));
      }
    };
    each(app, (kind, key) => {
      see(index.full.get(key), kind === 'full' ? SAME : CLOSE);
      if (kind === 'full') see(index.short.get(key), CLOSE);
    });
    for (const [other, how] of closeness) if (how === SAME && keyOf(other.name) === keyOf(app.name)) closeness.set(other, CALLED_THE_SAME);
    if (closeness.size) choices.set(app, { closeness, left: ranked(app, closeness) });
  }

  // Everybody asks for their best one. Who fits worse has to look on, but then only the same version will do.
  const taken = new Map();
  const waiting = [...choices.keys()];
  const fits = (app, other) => [choices.get(app).closeness.get(other), isSameVersion(app, other), -app.id.length];
  while (waiting.length) {
    const app = waiting.shift();
    const { left } = choices.get(app);
    const other = left.shift();
    if (!other) continue;
    const rival = taken.get(other);
    if (rival) {
      const [mine, theirs] = [fits(app, other), fits(rival, other)];
      const at = mine.findIndex((value, place) => value !== theirs[place]);
      const loser = at >= 0 && mine[at] > theirs[at] ? rival : app;
      const lost = choices.get(loser);
      lost.left = lost.left.filter((one) => isSameVersion(loser, one));
      waiting.push(loser);
      if (loser === app) continue;
    }
    taken.set(other, app);
  }
  return new Map([...taken].map(([other, app]) => [app, other]));
}

const LONGEST_NAME = 80;
const LONGEST_ABOUT = 110;
const LONGEST_VERSION = 40;
const MOST_WORDS = 6;
const IN_LATIN = /\p{Script=Latin}/u;

const isIn = (store, { id }) => id.startsWith(store);
const withoutStore = ({ id }) => id.slice(id.indexOf(':') + 1).toLowerCase();
const unique = (list) => [...new Set(list)];

/** One entry for the list from the packages of an app, one from each registry at most, the one for Windows first. */
function joinApp(parts) {
  const name = plainText((parts.find((one) => IN_LATIN.test(one.name)) ?? parts[0]).name, LONGEST_NAME);
  // Homebrew's descriptions are short and in English. The others can be anything.
  const about = [...parts].sort((a, b) => isIn(STORES.macos, b) - isIn(STORES.macos, a)).find((one) => one.about)?.about;
  // The page also searches the name and the ids, so a word that is in one of them says nothing new.
  const known = [name, ...parts.map(({ id }) => id)].map((one) => lettersOf(one.toLowerCase()));
  const words = unique(parts.flatMap((one) => [...one.words, ...one.names]).map((word) => plainText(word, LONGEST_NAME).toLowerCase()));
  const on = Object.assign({}, ...parts.map((one) => one.on));
  return {
    name,
    about: plainText(about, LONGEST_ABOUT),
    kind: 'app',
    on: Object.fromEntries(Object.entries(on).map(([computer, gets]) => [computer, { ...gets, version: plainText(gets.version, LONGEST_VERSION) || undefined }])),
    words: words.filter((word) => word && !known.some((one) => one.includes(lettersOf(word)))).slice(0, MOST_WORDS),
  };
}

/** The names that somebody wrote down for a tool on the start page. */
const writtenFor = (tool) => [
  ...Object.values(STORES).filter((store) => tool.id.startsWith(store)).map(() => tool.id),
  ...Object.entries({ winget: STORES.windows, cask: STORES.macos, flatpak: STORES.linux }).filter(([field]) => tool[field]).map(([field, store]) => store + tool[field]),
];

const EACH_LINE = '.*';

/** "PHP.PHP.*" stands for PHP.PHP.8.5, PHP.PHP.8.4 and so on: a package of its own for each line, here the newest first. */
function linesIn(packages, { winget = '' }) {
  if (!winget.endsWith(EACH_LINE)) return [];
  const start = STORES.windows + winget.slice(0, -EACH_LINE.length + 1);
  return [...packages.values()].filter(({ id }) => id.startsWith(start) && /^\d+(\.\d+)*$/.test(id.slice(start.length)))
    .map((one) => ({ line: one.id.slice(start.length), one })).sort((a, b) => compareVersions(b.line, a.line));
}

/** An app that somebody wrote down, while Flathub is out of reach. */
const unseen = (id, { name }) => ({ id, name, names: [name], about: '', on: { 'linux-x64': { id } }, words: [], sites: [] });

const firstNumbers = (version) => version?.match(/^\D*(\d+(?:\.\d+)?)/)?.[1];

/** "OpenJS.NodeJS.22" and "EclipseAdoptium.Temurin.21.JDK" are written down without their number. */
const withoutNumber = (name) => name.replace(/(?:\.\d+)+(?:\.\w+)?$/, '');

/**
 * Every app once, with what it is called on each kind of computer. "known" has the ones for the start page, which
 * are not in the list again. When there is a package for each line of versions, it also has these "lines".
 *
 * "written" are the well-known tools, with the names that other registries have for them. "programs" are all
 * command-line tools with the repository they come from. A program of these that comes without an installer is not
 * listed a second time, and one that is not made for some computer gets the package for it.
 */
export function describeApps(packages, written, programs) {
  const left = new Map(packages.map((one) => [one.id, one]));
  const knowsLinux = packages.some((one) => isIn(STORES.linux, one));
  const known = new Map();
  for (const tool of written) {
    const lines = linesIn(left, tool);
    const ids = [...writtenFor(tool), ...lines.slice(0, 1).map(({ one }) => one.id)];
    const parts = ids.map((id) => left.get(id) ?? (id.startsWith(STORES.linux) && !knowsLinux ? unseen(id, tool) : undefined)).filter(Boolean);
    for (const { id } of [...parts, ...lines.map(({ one }) => one)]) left.delete(id);
    if (parts.length) known.set(tool.id, { ...joinApp(parts), ...(lines.length && { lines: lines.map(({ line, one }) => ({ line, on: joinApp([one]).on })) }) });
  }
  const others = new Set(written.flatMap((tool) => tool.from ?? []).map((name) => name.toLowerCase()));
  for (const id of left.keys()) {
    const name = id.slice(id.indexOf(':') + 1).toLowerCase();
    if (others.has(name) || others.has(withoutNumber(name))) left.delete(id);
  }

  const byRepository = new Map();
  for (const program of programs) {
    const { repository, tool } = program;
    if (repository && tool.kind === 'tool') byRepository.set(repository, [...(byRepository.get(repository) ?? []), tool]);
  }
  const filled = [];
  for (const one of [...left.values()].sort((a, b) => oddness(a) - oddness(b) || byName(a, b))) {
    const names = new Set([...one.names, ...one.words].map(keyOf));
    const tool = [...sitesOf(one)].flatMap((site) => byRepository.get(repositoryIn(`https://${site}`)) ?? []).find((other) => [other.name, ...other.words].some((name) => names.has(keyOf(name))));
    if (!tool) continue;
    const gaps = Object.keys(one.on).filter((computer) => !tool.on[computer]);
    const theirs = firstNumbers(Object.values(tool.on).find(({ version }) => version)?.version);
    if (gaps.length && (!theirs || theirs === firstNumbers(one.version))) {
      for (const computer of gaps) tool.on[computer] = one.on[computer];
      filled.push(tool);
      left.delete(one.id);
    } else if (!gaps.length && one.isPortable) {
      // Somebody who imports their list from winget has it under this name.
      tool.words = unique([...tool.words, withoutStore(one)]);
      left.delete(one.id);
    }
  }

  const from = (store) => [...left.values()].filter((one) => isIn(store, one));
  const groups = new Map();
  for (const store of Object.values(STORES)) {
    const more = from(store);
    // What was found so far counts as one app each, under all of its names.
    const sofar = [...groups.values()].map((parts) => ({ ...parts[0], names: parts.flatMap((one) => one.names), sites: parts.flatMap((one) => one.sites), parts }));
    const partners = pairUp(more, sofar);
    for (const one of more) {
      if (partners.has(one)) partners.get(one).parts.push(one);
      else groups.set(one.id, [one]);
    }
  }
  return { known, apps: [...groups.values()].map(joinApp), filled };
}
