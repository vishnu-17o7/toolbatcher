// Turns the chosen tools into the lines a person pastes into a terminal.
//
// They are plain commands for mise, the program that does the installing. ToolBatcher has no script of its
// own, so nothing runs on anybody's computer except the lines they can read on the page.

import { COMPUTERS, DAY, SYSTEMS, computersOf, systemOf } from './list.js';
import { CONDA_FORGE, STORES, isFromStore, twinName, writeTool } from './names.js';
import { lineOf, whatYouGet } from './versions.js';

/** Every new release waits this long, so that a hijacked one can be noticed before anybody here gets it. */
export const WAIT_DAYS = 3;
const WAIT = `${WAIT_DAYS}d`;

/** mise's own sources and conda-forge. The others run install scripts from registries open to everybody. */
export const SOURCES = ['core', 'aqua', 'conda'];

/** The first shell is the usual one on that system. */
export const SHELLS = { linux: ['bash', 'zsh', 'fish'], macos: ['zsh', 'bash', 'fish'], windows: ['powershell'] };

export const MISE_DOCS = 'https://mise.jdx.dev/installing-mise.html';

/** The first version of mise that knows every line on the page. The last command to come was "config unset". */
export const OLDEST_MISE = '2026.12.16';
/** A project file also works with an older one. */
const OLDEST_FOR_PROJECTS = '2026.11.10';

/** Where the tools go on Windows when somebody's own folder has a name that not all of them can cope with. */
export const OWN_FOLDER = 'C:\\mise';

/**
 * Makes that folder and tells mise about it. In somebody's own folder mise cannot start most of what comes from
 * conda-forge when the name has a letter such as é, and a few of those tools cannot cope with a space.
 *
 * Everybody with an account on the computer may change what is in a new folder there. So nothing goes into it before
 * that is over, and the line stops at once if the folder is there already: somebody else may have made it.
 */
const MAKE_FOLDER = `mkdir ${OWN_FOLDER} -ErrorAction Stop; icacls ${OWN_FOLDER} /inheritance:r /grant:r "$env:USERDOMAIN\\\${env:USERNAME}:(OI)(CI)F"; if ($?) { setx MISE_DATA_DIR ${OWN_FOLDER}; $env:MISE_DATA_DIR = "${OWN_FOLDER}" }`;

/**
 * mise's official installer. It also makes the tools show up in every terminal that is opened afterwards, and it
 * leaves out versions of mise itself that are too new.
 *
 * On Windows with an ARM processor it gets the Intel version, which Windows runs there too. The version for ARM
 * would only find the few tools that are made for that.
 */
export function getMise(system, { shell = SHELLS[system][0], isArm = false, ownFolder = false } = {}) {
  if (system === 'windows') {
    const settings = { ...(isArm && { MISE_INSTALL_ARCH: 'x64' }), MISE_INSTALL_SHIMS_PATH: '1', MISE_MINIMUM_RELEASE_AGE: WAIT };
    return [...(ownFolder ? [MAKE_FOLDER] : []), `${Object.entries(settings).map(([name, value]) => `$env:${name} = "${value}"; `).join('')}irm https://mise.run/powershell | iex`];
  }
  if (!SHELLS[system].includes(shell)) throw new Error('This shell is not supported.');
  return [`curl -fsSL https://mise.run/${shell} | MISE_MINIMUM_RELEASE_AGE=${WAIT} sh`];
}

/** The name and version to install on this computer, where a tool can have another name than elsewhere. */
export function toInstall({ entry, get, tool }) {
  const id = get.id ?? entry.id;
  if (isFromStore(id)) return { id, ...(get.hidden && { hidden: true }), ...(tool?.stays && { stays: true }) };
  return { id, version: entry.version, wait: get.wait };
}

/**
 * How many days a version that came out on this day has surely been there. Nobody should wait less than they have to,
 * because what comes along with a tool is held to the same wait.
 */
export const daysOut = (day, now) => Math.min(WAIT_DAYS, Math.max(0, Math.floor(now / DAY - day - 1)));

/** Lets mise look for newer versions of itself and of the tools once a day. They wait as well, and exact versions stay. */
const AUTOMATIC = ['self_update.auto', 'tool_update.self_update_first', 'tool_update.global_auto'];

/** mise hands an app over to winget or Flatpak, or gets it from Homebrew's list. None of the settings hold for it. */
const getApp = ({ id }) => `mise bootstrap packages use -g --yes ${writeTool({ id })}`;

/** Flatpak gets apps from nowhere until somebody names a place. */
const ADD_FLATHUB = 'flatpak remote-add --user --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo';

const isTool = ({ id }) => !isFromStore(id);
const isApp = ({ id }) => isFromStore(id);
const isIn = (store) => ({ id }) => id.startsWith(store);

/** A tool with a "wait" of its own, in days, is one that somebody wants earlier than the settings say. */
const ageFor = ({ wait }, hasMise) => (wait === undefined && !hasMise ? '' : ` --minimum-release-age ${wait ?? WAIT_DAYS}d`);

/**
 * One line per tool, because mise switches on none of the tools in a command when one of them fails.
 *
 * The settings stay on the computer and also hold for later updates. Somebody who already uses mise keeps their own
 * settings: limiting the sources would break the tools they have from other ones.
 */
export function getTools(tools, { hasMise = false, automatic = false } = {}) {
  const settings = [`minimum_release_age ${WAIT}`, `enable_backends ${SOURCES.join(',')}`, ...(automatic ? AUTOMATIC.map((name) => `${name} true`) : [])];
  return [
    ...(tools.some(isTool) && !hasMise ? settings.map((setting) => `mise settings set ${setting}`) : []),
    ...(tools.some(isIn(STORES.linux)) ? [ADD_FLATHUB] : []),
    ...tools.map((tool) => (isApp(tool) ? getApp(tool) : `mise use -g${ageFor(tool, hasMise)} ${writeTool(tool)}`)),
  ];
}

/** What mise says about something that did not arrive. The page quotes these words, and the install check looks for them. */
export const NOT_THERE = { tool: 'would install', app: 'missing' };

/**
 * The lines that come last and install nothing. They show which of the tools are there, because an error is soon out of
 * sight while mise goes on with the others.
 *
 * All tools are named, for one that failed is not in mise's settings, and "mise ls --missing" would say nothing about
 * it. An app is in there from the start.
 */
export function checkTools(tools, { hasMise = false } = {}) {
  const names = new Map();
  for (const tool of tools.filter(isTool)) {
    const age = ageFor(tool, hasMise);
    names.set(age, [...(names.get(age) ?? []), writeTool(tool)]);
  }
  return [...[...names].map(([age, its]) => `mise install${age} --dry-run ${its.join(' ')}`), ...(tools.some(isApp) ? ['mise bootstrap packages status'] : [])];
}

/**
 * Somebody who got mise in another way also updates it in that way. Older versions of winget do not find a "hidden" app
 * on the computer any more, so it also gets the line that installs it, which brings the newest version.
 */
export const updateTools = (tools, { hasMise = false } = {}) => [
  ...(hasMise ? [] : ['mise self-update']),
  ...(tools.some(isTool) ? ['mise upgrade'] : []),
  ...(tools.some(isApp) ? ['mise bootstrap packages upgrade --yes'] : []),
  ...tools.filter(({ hidden }) => hidden).map(getApp),
];

/** What winget itself calls a program that came without an installer, once it is there. All its versions find that. */
export const nameThere = (name) => `${name}_Microsoft.Winget.Source_8wekyb3d8bbwe`;

function removeFromWindows({ id, hidden }) {
  const name = id.slice(STORES.windows.length);
  return `winget uninstall ${hidden ? `--product-code ${nameThere(name)}` : `--exact --id ${name}`}`;
}

/**
 * Takes the tools out of the settings and deletes them. Without --yes mise stops to ask, and where it cannot
 * ask it keeps the files, with stand-ins for the commands that would hide a later install from elsewhere.
 *
 * mise has no command that removes an app from Windows or Linux again. On a Mac it removes all apps that it installed
 * and that are in no list any more. That line and the one for Flatpak ask first, so nothing may come after them: some
 * terminals would take the next line for the answer.
 *
 * What "stays" is something that other programs on the computer may need by now.
 */
export function removeTools(all) {
  const tools = all.filter(({ stays }) => !stays);
  const programs = tools.filter(isTool);
  const flatpaks = tools.filter(isIn(STORES.linux)).map(({ id }) => id.slice(STORES.linux.length));
  return [
    ...(programs.length ? [`mise unuse -g --yes ${programs.map(({ id }) => writeTool({ id })).join(' ')}`] : []),
    ...tools.filter(isApp).map(({ id }) => `mise config unset -g "bootstrap.packages.'${writeTool({ id })}'"`),
    ...tools.filter(isIn(STORES.windows)).map(removeFromWindows),
    ...(flatpaks.length ? [`flatpak uninstall --user ${flatpaks.join(' ')}`] : []),
    ...(tools.some(isIn(STORES.macos)) ? ['mise bootstrap packages prune --manager brew-cask --force'] : []),
  ];
}

/**
 * Deletes mise with its settings and every tool it installed. It asks first, because some may be from before.
 *
 * Windows deletes no program that is running, so there mise would stop at itself and leave the tools behind. A folder of
 * its own only gets empty. It stays listed in the Path, so somebody else could make a new one and put programs into it.
 */
export function removeMise(system, { ownFolder = false } = {}) {
  if (system !== 'windows') return ['mise implode --config'];
  const places = ['$HOME\\.local\\bin\\mise*.exe', '$HOME\\.config\\mise', '$HOME\\.local\\state\\mise', ownFolder ? `${OWN_FOLDER}\\*` : '$env:LOCALAPPDATA\\mise', '$env:TEMP\\mise'];
  return [`Remove-Item -Recurse -Force -Confirm ${places.join(', ')}`];
}

/** What to ask conda-forge for, or nothing when it has none that works on this kind of computer. */
function onCondaForge({ tool, entry: { id, version }, get }, computer) {
  if (id.startsWith(CONDA_FORGE)) {
    // mise gets one of these from elsewhere when it does not work here, or when only conda itself finds its command.
    const its = tool.skip?.[systemOf(computer)] === 'path' ? id : (get.id ?? id);
    return its.startsWith(CONDA_FORGE) ? { id: its, version } : undefined;
  }
  const its = tool.twin && whatYouGet(tool.twin, version, computer);
  if (!its || its.missing) return undefined;
  // Not every release of mise's own tools comes to conda-forge. The newest of the same line is close.
  return { id: CONDA_FORGE + twinName(tool), version: its.checked ? version : lineOf(tool.twin, version)?.line };
}

/**
 * The same list for conda, mamba and pixi, so that nobody depends on mise. They have only conda-forge to choose from,
 * and take new releases at once.
 */
export function environmentFile(items, name, computer) {
  const lines = items.map((item) => {
    const wanted = writeTool(item.entry);
    const its = onCondaForge(item, computer);
    if (!its) return `  # conda-forge has nothing that works here: ${wanted}`;
    const line = `  - ${writeTool(its).slice(CONDA_FORGE.length).replace('@', '=')}`;
    return its.version === item.entry.version ? line : `${line}  # conda-forge may not have ${item.entry.version}`;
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
 * The same list as a file for a project folder, for people on every system: also with what the one who makes it
 * cannot have. It holds no settings, so mise accepts it without asking. Where a tool does not exist for somebody's
 * computer, or has another name or needs something else there, the file says so.
 *
 * With apps in it mise would ask everybody to trust the file first, so it only tells how to get them.
 */
export function projectFile(resolved) {
  const items = resolved.filter(({ tool, neededBy }) => tool && !neededBy);
  const rows = items.flatMap(({ tool, entry }) => {
    const names = new Map();
    for (const computer of COMPUTERS) {
      const get = whatYouGet(tool, entry.version, computer);
      if (get.missing) continue;
      const { id } = toInstall({ entry, get });
      names.set(id, [...(names.get(id) ?? []), computer]);
    }
    return [...names].map(([id, computers]) => ({ id, version: entry.version, computers }));
  });
  for (const { tool } of items) {
    for (const [system, ids] of Object.entries(tool.needs ?? {})) {
      for (const id of ids) if (!rows.some((row) => row.id === id)) rows.push({ id, computers: computersOf([system]) });
    }
  }
  const isOwn = ({ id }) => !isFromStore(id);
  const lines = rows.filter(isOwn).map(({ id, version = 'latest', computers }) => {
    writeTool({ id, version });
    const key = /^[a-z0-9_-]+$/.test(id) ? id : `"${id}"`;
    if (computers.length === COMPUTERS.length) return `${key} = "${version}"`;
    return `${key} = { version = "${version}", os = [${platforms(computers).map((name) => `"${name}"`).join(', ')}] }`;
  });
  const apps = rows.filter((row) => !isOwn(row)).map(({ id, computers }) => `#   ${systemOf(computers[0])}: ${getApp({ id })}`);
  const more = apps.length ? `\n# mise gets these only for a whole computer, not for a project:\n${[...new Set(apps)].sort().join('\n')}\n` : '';
  return `min_version = "${OLDEST_FOR_PROJECTS}"\n\n[tools]\n${lines.join('\n')}\n${more}`;
}
