// Reads the aqua registry: the public list of ready-made downloads that mise gets most of its own tools from.

import { parse } from 'yaml';

import { COMPUTERS } from '../../src/core/list.js';
import { onGitHub } from './repositories.mjs';

/** Every version of mise carries a copy of the registry, so this is what people really get. */
export const registryOf = (version) => `https://raw.githubusercontent.com/jdx/mise/v${version}/vendor/aqua-registry/registry.yml`;

/** The other kinds build a program from its source, which mise only does with sources that the page keeps off. */
const READY_MADE = new Set(['github_release', 'github_archive', 'github_content', 'http']);
const NAMES = { linux: 'linux', macos: 'darwin', windows: 'windows', x64: 'amd64', arm64: 'arm64' };

/** An entry can have rules for some of its versions. This says whether one is about the newest: ">= 2.0" is, "<= 1.4" is not. */
function isForNewest(constraint) {
  const text = String(constraint ?? 'true').trim();
  return text === '' || text === 'true' || (text.includes('>') && !/<|==|!=/.test(text));
}

const isSaid = (value) => value !== undefined && value !== '' && !(Array.isArray(value) && !value.length);

/** A rule with everything that a more special one says instead. */
const merge = (rule, special = {}) => ({ ...rule, ...Object.fromEntries(Object.entries(special).filter(([, value]) => isSaid(value))) });

function newestRule(entry) {
  if (isForNewest(entry.version_constraint)) return entry;
  const rule = entry.version_overrides?.find((other) => isForNewest(other.version_constraint));
  return rule && merge(entry, rule);
}

const isNamed = (names, system, chip) => !names?.length || ['all', system, chip, `${system}/${chip}`].some((name) => names.includes(name));

const ARCHIVE = /\.(?:zip|7z|tar|t[gx]z|tbz2?|gz|xz|bz2|zst)$/;

/**
 * Windows only starts files with certain endings. mise adds ".exe" to a download that is a single file, unless the
 * registry says not to: then it installs something that nobody can start. Scripts and Java archives start neither way.
 */
function startsOnWindows(rule) {
  const special = rule.overrides?.find(({ goos, goarch, envs }) => (!goos || goos === 'windows') && (!goarch || goarch === 'amd64') && isNamed(envs, 'windows', 'amd64'));
  const { type, format, asset, url, complete_windows_ext: addsEnding = true } = merge(rule, special);
  if (type === 'github_content' || type === 'github_archive') return false;
  const name = String((type === 'http' ? url : asset) ?? '');
  const isSingle = format ? format === 'raw' : !ARCHIVE.test(name);
  return !isSingle || name.endsWith('.exe') || (addsEnding && !name.endsWith('.jar'));
}

/** Programs for Intel Macs also run on newer ones, but only with something that has to be installed first. */
const worksOn = (rule) => COMPUTERS.filter((computer) => {
  const [system, chip] = computer.split('-').map((part) => NAMES[part]);
  if (rule.rosetta2 && computer === 'macos-arm64') return false;
  return isNamed(rule.supported_envs, system, chip) && (system !== 'windows' || startsOnWindows(rule));
});

const last = (id) => id.slice(id.lastIndexOf('/') + 1);

/** All tools that mise can download from there, with their names, their repository and the computers they are made for. */
export function readAqua(text) {
  const tools = [];
  for (const entry of parse(text, { logLevel: 'error' }).packages) {
    const repository = entry.repo_owner && entry.repo_name ? `${entry.repo_owner}/${entry.repo_name}` : undefined;
    const id = entry.name ?? repository ?? entry.path;
    const rule = newestRule(entry);
    if (!id || !rule || !READY_MADE.has(rule.type) || rule.no_asset || rule.error_message) continue;
    const computers = worksOn(rule);
    if (!computers.length) continue;
    const commands = (rule.files ?? []).map(({ name }) => name).filter((name) => typeof name === 'string');
    tools.push({
      id,
      short: last(id).toLowerCase(),
      about: entry.description,
      repository: repository && onGitHub(repository),
      computers,
      commands,
      words: [...commands, ...(entry.aliases ?? []).map(({ name }) => last(String(name))), ...(entry.search_words ?? [])].map((word) => String(word).toLowerCase()),
    });
  }
  return tools;
}
