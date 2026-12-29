// Turns the chosen tools into the lines a person pastes into a terminal.
//
// They are plain commands for mise, the program that does the installing. ToolBatcher has no script of its
// own, so nothing runs on anybody's computer except the lines they can read on the page.

import { COMPUTERS, DAY, SYSTEMS, computersOf, systemOf } from './list.js';
import { CONDA_FORGE, writeTool } from './names.js';
import { whatYouGet } from './versions.js';

/** Every new release waits this long, so that a hijacked one can be noticed before anybody here gets it. */
export const WAIT_DAYS = 3;
const WAIT = `${WAIT_DAYS}d`;

/** mise's own sources and conda-forge. The others run install scripts from registries open to everybody. */
export const SOURCES = ['core', 'aqua', 'conda'];

/** The first shell is the usual one on that system. */
export const SHELLS = { linux: ['bash', 'zsh', 'fish'], macos: ['zsh', 'bash', 'fish'], windows: ['powershell'] };

export const MISE_DOCS = 'https://mise.jdx.dev/installing-mise.html';

/** Before this version mise could not limit which sources it uses. */
export const OLDEST_MISE = '2026.11.10';

/**
 * mise's official installer. It also makes the tools show up in every terminal that is opened afterwards, and it
 * leaves out versions of mise itself that are too new.
 *
 * On Windows with an ARM processor it gets the Intel version, which Windows runs there too. The version for ARM
 * would only find the few tools that are made for that.
 */
export function getMise(system, { shell = SHELLS[system][0], isArm = false } = {}) {
  if (system === 'windows') {
    const settings = { ...(isArm && { MISE_INSTALL_ARCH: 'x64' }), MISE_INSTALL_SHIMS_PATH: '1', MISE_MINIMUM_RELEASE_AGE: WAIT };
    return [`${Object.entries(settings).map(([name, value]) => `$env:${name} = "${value}"; `).join('')}irm https://mise.run/powershell | iex`];
  }
  if (!SHELLS[system].includes(shell)) throw new Error('This shell is not supported.');
  return [`curl -fsSL https://mise.run/${shell} | MISE_MINIMUM_RELEASE_AGE=${WAIT} sh`];
}

/** The name and version to install on this computer, where a tool can have another name than elsewhere. */
export const toInstall = ({ entry, get }) => ({ id: get.id ?? entry.id, version: entry.version, wait: get.wait });

/**
 * How many days a version that came out on this day has surely been there. Nobody should wait less than they have to,
 * because what comes along with a tool is held to the same wait.
 */
export const daysOut = (day, now) => Math.min(WAIT_DAYS, Math.max(0, Math.floor(now / DAY - day - 1)));

/** Lets mise look for newer versions of itself and of the tools once a day. They wait as well, and exact versions stay. */
const AUTOMATIC = ['self_update.auto', 'tool_update.self_update_first', 'tool_update.global_auto'];

/**
 * One line per tool, because mise switches on none of the tools in a command when one of them fails. A tool with a
 * "wait" of its own, in days, is one that somebody wants earlier than usual.
 *
 * The settings stay on the computer and also hold for later updates. Somebody who already uses mise keeps their own
 * settings: limiting the sources would break the tools they have from other ones.
 */
export function getTools(tools, { hasMise = false, automatic = false } = {}) {
  if (!tools.length) return [];
  const settings = [`minimum_release_age ${WAIT}`, `enable_backends ${SOURCES.join(',')}`, ...(automatic ? AUTOMATIC.map((name) => `${name} true`) : [])];
  const lines = tools.map(({ wait = hasMise ? WAIT_DAYS : undefined, ...tool }) => `mise use -g${wait === undefined ? '' : ` --minimum-release-age ${wait}d`} ${writeTool(tool)}`);
  return [...(hasMise ? [] : settings.map((setting) => `mise settings set ${setting}`)), ...lines];
}

/** Somebody who got mise in another way also updates it in that way. */
export const updateTools = ({ hasMise = false } = {}) => [...(hasMise ? [] : ['mise self-update']), 'mise upgrade'];

/**
 * Takes the tools out of the settings and deletes them. Without --yes mise stops to ask, and where it cannot
 * ask it keeps the files, with stand-ins for the commands that would hide a later install from elsewhere.
 */
export function removeTools(tools) {
  return tools.length ? [`mise unuse -g --yes ${tools.map(({ id }) => writeTool({ id })).join(' ')}`] : [];
}

/** Deletes mise with its settings and every tool it installed. It asks first, because some may be from before. */
export const removeMise = () => ['mise implode --config'];

/** What conda-forge calls a tool that mise gets from elsewhere, or nothing when it does not have it. */
const condaName = (tool, id) => (id.startsWith(CONDA_FORGE) ? id.slice(CONDA_FORGE.length) : tool.conda ?? tool.same?.find((name) => !name.includes(':')));

/**
 * The same list for conda, mamba and pixi, so that nobody depends on mise. They have only conda-forge to choose from,
 * and take new releases at once.
 */
export function environmentFile(items, name) {
  const lines = items.map(({ tool, entry }) => {
    const checked = writeTool(entry);
    const its = condaName(tool, entry.id);
    return its ? `  - ${its}${entry.version ? `=${entry.version}` : ''}` : `  # ${checked} is not on conda-forge`;
  });
  const title = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `name: ${title || 'tools'}\nchannels:\n  - conda-forge\n  - nodefaults\ndependencies:\n${lines.join('\n')}\n`;
}

/** "linux" for all Linux computers, or "linux/arm64" for some of them. */
function platforms(computers) {
  return SYSTEMS.flatMap((system) => {
    const some = computers.filter((computer) => systemOf(computer) === system);
    return some.length === computersOf([system]).length ? [system] : some.map((computer) => computer.replace('-', '/'));
  });
}

/**
 * The same list as a file for a project folder. It holds no settings, so mise accepts it without asking. Where a
 * tool does not exist for somebody's computer, or has another name there, the file says so.
 */
export function projectFile(items) {
  const lines = items.flatMap(({ tool, entry }) => {
    const names = new Map();
    for (const computer of COMPUTERS) {
      const get = whatYouGet(tool, entry.version, computer);
      if (get.missing) continue;
      const { id } = toInstall({ entry, get });
      names.set(id, [...(names.get(id) ?? []), computer]);
    }
    return [...names].map(([id, computers]) => {
      writeTool({ id, version: entry.version });
      const key = /^[a-z0-9_-]+$/.test(id) ? id : `"${id}"`;
      const version = `"${entry.version ?? 'latest'}"`;
      if (computers.length === COMPUTERS.length) return `${key} = ${version}`;
      return `${key} = { version = ${version}, os = [${platforms(computers).map((name) => `"${name}"`).join(', ')}] }`;
    });
  });
  return `min_version = "${OLDEST_MISE}"\n\n[tools]\n${lines.join('\n')}\n`;
}
