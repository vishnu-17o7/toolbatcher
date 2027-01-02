// Reads winget-pkgs, the registry behind winget, the package manager that comes with Windows. Every version of every
// package has a folder there with a few small files.

import { parse } from 'yaml';

import { DAY } from '../../src/core/list.js';
import { STORES, isToolId } from '../../src/core/names.js';
import { compareVersions } from './conda-version.mjs';

const ADDRESS = 'https://github.com/microsoft/winget-pkgs.git';
const FOLDER = 'manifests';

const INSTALLER = '.installer.yaml';
const TEXT = /^\.locale\.([\w-]+)\.yaml$/;
const RUNS_ON_X64 = ['x64', 'x86', 'neutral'];

/** Firefox has a package of its own for each of a hundred languages. The one without a language asks Windows for it. */
const LANGUAGE = /^(?!dev$|gui$|lts$|ui$)[a-z]{2,3}(-(?:[A-Z]{2}|valencia))?$/;

/** Every value as it is written. Otherwise version 1.10 would become the number 1.1. */
const read = (text) => parse(text, { schema: 'failsafe', logLevel: 'error' }) ?? {};

/** Which files to read: those of the newest version of each package. "see" takes in the files one by one. */
export class Manifests {
  packages = new Map();

  // "manifests/m/Microsoft/PowerToys/0.96.1/Microsoft.PowerToys.installer.yaml"
  see = (file, path) => {
    const parts = path.split('/');
    const id = parts.slice(2, -2).join('.');
    const version = parts.at(-2);
    const rest = parts.at(-1).slice(id.length);
    if (parts.length < 6 || !(rest === INSTALLER || TEXT.test(rest))) return;
    let known = this.packages.get(id);
    if (known && known.version !== version) {
      const order = compareVersions(version, known.version);
      if (order < 0) return;
      if (order > 0) known = undefined;
    }
    if (!known) this.packages.set(id, known = { version, texts: [] });
    if (rest === INSTALLER) known.installer = file;
    else known.texts.push(file);
  };

  /** The packages that a command can name, each with its files. */
  chosen() {
    const names = new Set([...this.packages.keys()].map((id) => id.toLowerCase()));
    return [...this.packages].filter(([id, { installer, texts }]) => {
      const dot = id.lastIndexOf('.');
      const isTranslation = LANGUAGE.test(id.slice(dot + 1)) && names.has(id.slice(0, dot).toLowerCase());
      return installer && texts.length && !isTranslation && isToolId(STORES.windows + id);
    }).map(([id, { version, installer, texts }]) => ({ id, version, installer, texts }));
  }
}

const listOf = (value) => (Array.isArray(value) ? value : []);

/** Without numbers and without what stands in brackets. About the same is left of a name when winget compares two. */
const lettersIn = (text) => text.toLowerCase().replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ').replace(/[^\p{L}]/gu, '');

/**
 * Older versions of winget do not find a program again that came without an installer when another package has the same
 * name and publisher, as PHP 8.5 and PHP 8.6 do. They say that neither of them is on the computer.
 */
export function markHidden(packages) {
  for (const alike of Map.groupBy(packages, ({ name, publisher }) => `${lettersIn(name)} ${lettersIn(publisher)}`).values()) {
    if (alike.length > 1) for (const { on, isAlwaysPortable } of alike) if (isAlwaysPortable) on['windows-x64'].hidden = true;
  }
  return packages;
}

/** One package as it is on Windows, or nothing when no installer of it runs there. */
export function describeWinget({ id, version }, installerText, texts) {
  const installer = read(installerText);
  // Each installer only says what is different about it.
  const installers = listOf(installer.Installers).map((one) => ({ ...installer, ...one }));
  const fitting = installers.filter((one) => RUNS_ON_X64.includes(String(one.Architecture).toLowerCase()));
  if (!fitting.length) return undefined;
  const isPortable = (one) => (one.InstallerType === 'zip' ? one.NestedInstallerType : one.InstallerType) === 'portable';
  const languages = texts.map(read);
  const english = languages.find((one) => /^en\b/i.test(one.PackageLocale));
  const usual = languages.find((one) => one.ManifestType === 'defaultLocale') ?? languages[0];
  // A translation only holds what differs.
  const about = { ...usual, ...english };
  const released = Date.parse(installer.ReleaseDate ?? installers[0].ReleaseDate);
  const [, ...ownName] = id.split('.');
  const name = about.PackageName ?? ownName.join(' ');
  return {
    id: STORES.windows + id,
    name,
    names: [name, ownName.join(' ')],
    publisher: about.Publisher ?? '',
    about: about.ShortDescription ?? '',
    version,
    on: { 'windows-x64': { id: STORES.windows + id, version, day: released ? Math.floor(released / DAY) : undefined } },
    words: [about.Moniker, ...listOf(installer.Commands)].filter(Boolean),
    sites: [about.PackageUrl, about.PublisherUrl, ...installers.map((one) => one.InstallerUrl)],
    isPortable: installers.some(isPortable),
    isAlwaysPortable: fitting.every(isPortable),
  };
}

/** Everything that winget has. */
export async function readWinget(open) {
  const repository = await open(ADDRESS);
  const manifests = new Manifests();
  await repository.list(FOLDER, manifests.see);
  const chosen = manifests.chosen();
  const files = await repository.read(chosen.flatMap(({ installer, texts }) => [installer, ...texts]));
  return markHidden(chosen.map((one) => describeWinget(one, files.get(one.installer), one.texts.map((file) => files.get(file)))).filter(Boolean));
}
