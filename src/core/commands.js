// Turns the chosen tools into the lines a person pastes into a terminal.
//
// They are plain commands for mise, the program that does the installing. ToolBatcher has no script of its
// own, so nothing runs on anybody's computer except the lines they can read on the page.

import { isByHand, writeTool } from './names.js';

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

/** mise's official installer. It also makes the tools show up in every terminal that is opened afterwards. */
export function getMise(system, shell = SHELLS[system][0]) {
  if (system === 'windows') return ['$env:MISE_INSTALL_SHIMS_PATH = 1; irm https://mise.run/powershell | iex'];
  if (!SHELLS[system].includes(shell)) throw new Error('This shell is not supported.');
  return [`curl -fsSL https://mise.run/${shell} | sh`];
}

const installable = (tools) => tools.filter((tool) => !isByHand(tool.id));

/**
 * One line per tool, because mise switches on none of the tools in a command when one of them fails.
 *
 * The two settings stay on the computer and also hold for later updates. Somebody who already uses mise keeps
 * their own settings: limiting the sources would break the tools they have from other ones.
 */
export function getTools(tools, { hasMise = false, newest = false } = {}) {
  const names = installable(tools).map(writeTool);
  if (!names.length) return [];
  const wait = newest ? ' --minimum-release-age 0d' : hasMise ? ` --minimum-release-age ${WAIT}` : '';
  const settings = [`mise settings set minimum_release_age ${WAIT}`, `mise settings set enable_backends ${SOURCES.join(',')}`];
  return [...(hasMise ? [] : settings), ...names.map((name) => `mise use -g${wait} ${name}`)];
}

export const updateTools = () => ['mise upgrade'];

/**
 * Takes the tools out of the settings and deletes them. Without --yes mise stops to ask, and where it cannot
 * ask it keeps the files, with stand-ins for the commands that would hide a later install from elsewhere.
 */
export function removeTools(tools) {
  const names = installable(tools).map(({ id }) => writeTool({ id }));
  return names.length ? [`mise unuse -g --yes ${names.join(' ')}`] : [];
}

/** Deletes mise with its settings and every tool it installed. It asks first, because some may be from before. */
export const removeMise = () => ['mise implode --config'];

/** The same list as a file for a project folder. It holds no settings, so mise accepts it without asking. */
export function projectFile(tools) {
  const lines = installable(tools).map((tool) => {
    writeTool(tool);
    const key = /^[a-z0-9_-]+$/.test(tool.id) ? tool.id : `"${tool.id}"`;
    return `${key} = "${tool.version ?? 'latest'}"`;
  });
  return `min_version = "${OLDEST_MISE}"\n\n[tools]\n${lines.join('\n')}\n`;
}
