// Reads the list of programs that somebody already has, as their package manager prints it, and finds the
// same tools here. All of it happens on the page: nothing that is pasted leaves the browser.

import { idsOf } from './catalog.js';
import { STORES, isFromStore } from './names.js';
import { inLine } from './versions.js';

const LONGEST_TEXT = 2_000_000;
const MOST_NAMES = 5000;

const COMMAND = /^(?:\$ |> )?(?:sudo )?(?:apt|apt-get|dnf|yum|pacman|brew|winget|choco|scoop|mise|snap)(?: (?:install|add|use|upgrade|-S\w*))+ /;
const NOT_NAMES = new Set(['install', 'installed', 'hold', 'deinstall', 'latest', 'lts']);
const VERSION = /^v?\d[\w.+:~-]*$/;

const entry = (name, version) => ({ name: String(name).trim(), version: version === undefined ? undefined : String(version).replace(/^v(?=\d)/, '') });

/** winget export, scoop export and "mise ls --json". */
function fromJson(data) {
  if (Array.isArray(data?.Sources)) {
    return data.Sources.flatMap((source) => source?.Packages ?? []).map((one) => entry(one?.PackageIdentifier ?? '', one?.Version));
  }
  if (Array.isArray(data?.apps)) return data.apps.map((one) => entry(one?.Name ?? '', one?.Version));
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return Object.entries(data).filter(([, value]) => Array.isArray(value)).map(([name, [first]]) => entry(name, first?.requested_version ?? first?.version));
  }
  return [];
}

/** The [tools] part of a mise.toml. */
function fromMiseToml(lines) {
  const names = [];
  let inside = false;
  for (const line of lines) {
    if (line.startsWith('[')) inside = line === '[tools]';
    const found = inside && line.match(/^"?([^"=\s]+)"?\s*=\s*(?:\[\s*|\{.*?version\s*=\s*)?"([^"]*)"/);
    if (found) names.push(entry(found[1], found[2]));
  }
  return names;
}

function fromLine(line) {
  const brewfile = line.match(/^(\w+) ["']([^"']+)["']/);
  if (brewfile) {
    const [, kind, name] = brewfile;
    return kind === 'cask' ? [{ ...entry(name), isApp: true }] : kind === 'brew' ? [entry(name.split('/').at(-1))] : kind === 'flatpak' ? [entry(name)] : [];
  }
  const chocolatey = line.match(/<package\s+id="([^"]+)"(?:\s+version="([^"]+)")?/);
  if (chocolatey) return [entry(chocolatey[1], chocolatey[2])];
  if (line.startsWith('<')) return [];
  const apt = line.match(/^([^\s/]+)\/\S+ \S+ \S+(?: \[.*\])?$/);
  if (apt) return [entry(apt[1])];

  const names = [];
  for (const word of line.replace(COMMAND, '').split(/[\s,;|]+/).filter(Boolean)) {
    if (/^[~/([]/.test(word)) break;
    if (word.startsWith('-') || NOT_NAMES.has(word)) continue;
    if (VERSION.test(word)) {
      if (names.length && names.at(-1).version === undefined) names.at(-1).version = word.replace(/^v/, '');
    } else {
      // A Homebrew tap: "somebody/tap/tool".
      names.push(entry(word.split('/').at(-1)));
    }
  }
  return names;
}

/** Every program named in the text, with its version where the format has one. */
export function readNames(text) {
  const clean = text.slice(0, LONGEST_TEXT).replace(/^\uFEFF/, '').trim();
  let names;
  if (/^[[{]/.test(clean)) {
    try {
      names = fromJson(JSON.parse(clean));
    } catch {
      names = undefined;
    }
  }
  if (!names) {
    const lines = clean.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
    names = lines.includes('[tools]') ? fromMiseToml(lines) : lines.flatMap(fromLine);
  }
  return names.filter(({ name }) => name).slice(0, MOST_NAMES);
}

/** "git" for conda:git, and "yubikey-agent" for aqua:FiloSottile/yubikey-agent. */
const bare = (id) => id.slice(Math.max(id.indexOf(':'), id.lastIndexOf('/')) + 1).toLowerCase();

/** All the names that other package managers use for the well-known tools. */
function nameIndex(tools) {
  const index = new Map();
  const put = (name, tool) => {
    const key = name.toLowerCase();
    if (!index.has(key)) index.set(key, tool);
  };
  const known = tools.filter((tool) => tool.group);
  for (const tool of known) for (const name of tool.from ?? []) put(name, tool);
  for (const tool of known) for (const name of [tool.id, ...idsOf(tool).map(bare), tool.name, tool.command ?? tool.name, ...(tool.same ?? []).map(bare)]) put(name, tool);
  return index;
}

/**
 * Splits a version off a name. Every package manager has its own way to write it: python@3.12, python3.12,
 * openjdk-21-jdk, OpenJS.NodeJS.22.
 */
function* readings({ name, version }) {
  const lower = name.toLowerCase();
  yield [lower, version];
  const at = lower.match(/^(.+)@v?(\d[\w.]*)$/);
  if (at) yield [at[1], at[2]];
  if (lower.endsWith('@latest')) yield [lower.slice(0, -7), undefined];
  const winget = lower.match(/^([a-z][\w-]*(?:\.[a-z][\w-]*)+?)\.(\d+(?:\.\d+)*)(?:\.\w+)?$/);
  if (winget) yield [winget[1], winget[2]];
  const debian = lower.match(/^([a-z][a-z+]*?)-?(\d+(?:\.\d+)*)(?:-(?:jdk|jre|cli|go|dev|headless|full|venv))*$/);
  if (debian) yield [debian[1], debian[2]];
}

/** What Windows and other programs put there by themselves. Nobody chose it, so nobody has to take it along. */
const CAME_BY_ITSELF = /^microsoft\.(?:appinstaller|edge|edgewebview2runtime|onedrive|teams\.free|ui\.xaml|vclibs|vcredist|windowsappruntime|gameinput|dotnet\.\w*runtime|dotnet\.framework)(?:\.|$)/;

/** The names that apps have in winget and on Flathub have a dot in them, so nothing else is called like that. */
function appIndex(tools) {
  const index = new Map();
  for (const tool of tools) {
    for (const id of idsOf(tool)) if (isFromStore(id)) index.set(id.toLowerCase(), tool);
    // Programs that are in winget as well carry its name for them as one of their own.
    if (!tool.group) for (const word of tool.words) if (word.includes('.')) index.set(STORES.windows + word, tool);
  }
  return ({ name, isApp }) => {
    const lower = name.toLowerCase();
    if (isApp) return index.get(STORES.macos + lower);
    return lower.includes('.') ? index.get(STORES.windows + lower) ?? index.get(STORES.linux + lower) : undefined;
  };
}

/**
 * Three groups: what is certainly the same, what happens to have the same name, and names that are not here.
 * A Linux computer lists hundreds of system packages, so the second group is for choosing from by hand.
 */
export function matchTools(names, tools) {
  const index = nameIndex(tools);
  const findApp = appIndex(tools);
  const others = new Map(tools.filter((tool) => !tool.group && tool.kind !== 'library').flatMap((tool) => idsOf(tool).map((id) => [bare(id), tool])).reverse());
  const found = new Map();
  const also = new Map();
  const unknown = new Set();
  for (const one of names) {
    let match;
    for (const [name, version] of readings(one)) {
      const tool = index.get(name);
      if (!tool) continue;
      const line = version && tool.lines.find((each) => inLine(version, each.line));
      match = { tool, version: line?.line };
      break;
    }
    const app = match ? undefined : findApp(one);
    if (app && !CAME_BY_ITSELF.test(one.name.toLowerCase())) match = { tool: app };
    const other = app ?? others.get(one.name.toLowerCase());
    if (match) {
      if (!found.has(match.tool.id)) found.set(match.tool.id, match);
    } else if (other) {
      also.set(other.id, { tool: other });
    } else {
      unknown.add(one.name);
    }
  }
  for (const id of found.keys()) also.delete(id);
  return { found: [...found.values()], also: [...also.values()], unknown: [...unknown] };
}

/** How to print that list on each system. On Windows and macOS the line puts it on the clipboard. */
export const LIST_COMMANDS = {
  windows: [{ label: 'PowerShell, with winget', line: 'winget export -o "$env:TEMP\\apps.json"; Get-Content "$env:TEMP\\apps.json" | Set-Clipboard' }],
  macos: [{ label: 'Terminal, with Homebrew', line: 'brew bundle dump --file=- | pbcopy' }],
  linux: [
    { label: 'Ubuntu and Debian', line: 'apt-mark showmanual' },
    { label: 'Fedora', line: "dnf repoquery --userinstalled --qf '%{name}\\n'" },
    { label: 'Arch', line: 'pacman -Qqe' },
    { label: 'Apps from Flatpak', line: 'flatpak list --app --columns=application' },
  ],
};
