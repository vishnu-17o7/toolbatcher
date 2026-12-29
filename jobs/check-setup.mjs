// Does what a person does with the page, on a real computer: pastes step 1 into a terminal, opens a new one,
// pastes step 2, opens another one and tries every tool. Then pastes step 2 again, updates, removes the tools, gets
// two of them back and at last removes mise with everything it has.
//
//   node jobs/check-setup.mjs --shell zsh [--kit starter] [--apps]
//
// With --apps a few apps from winget, Homebrew's list or Flathub are part of the setup. This changes the computer it
// runs on, so it is meant for the throwaway machines on GitHub.

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { getMise, getTools, removeMise, removeTools, updateTools } from '../src/core/commands.js';
import { STORES, isFromStore } from '../src/core/names.js';

const SYSTEM = { linux: 'linux', darwin: 'macos', win32: 'windows' }[process.platform];
const ALSO = { node: ['npm'], python: ['pip'] };
const { values: { shell, kit, apps: withApps } } = parseArgs({ options: { shell: { type: 'string' }, kit: { type: 'string', default: 'starter' }, apps: { type: 'boolean', default: false } } });

const read = async (file) => JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), 'utf8'));
const known = new Map((await read('tools.json')).tools.map((tool) => [tool.id, tool]));
const tools = (await read('kits.json')).find(({ id }) => id === kit).tools.map((id) => ({ id })).filter(({ id }) => !isFromStore(id));
const commands = tools.flatMap(({ id }) => [known.get(id).command, ...(ALSO[id] ?? [])]);

/** What a Mac calls the apps that are tried: one comes as a plain folder, one as a disk image, one has an installer. */
const FOLDERS = { 'winget:Microsoft.VisualStudioCode': 'Visual Studio Code.app', 'winget:VideoLAN.VLC': 'VLC.app', 'winget:Zoom.Zoom': 'zoom.us.app' };
/** mise never removes an app with an installer from a Mac, and the page says so. */
const STAYS = SYSTEM === 'macos' ? ['winget:Zoom.Zoom'] : [];
/** Linux gets only one, because each needs hundreds of megabytes. Windows also gets the tools that only winget has for it. */
const TRIED = { windows: ['winget:Microsoft.VisualStudioCode', 'winget:VideoLAN.VLC'], macos: Object.keys(FOLDERS), linux: ['winget:VideoLAN.VLC'] }[SYSTEM];
let apps = [...known.values()].filter((tool) => withApps && (TRIED.includes(tool.id) || (SYSTEM === 'windows' && tool.winget))).map(({ id, command, cask, flatpak, winget = id.slice(STORES.windows.length) }) => {
  const name = { windows: winget, macos: cask, linux: flatpak }[SYSTEM];
  return { name, id: STORES[SYSTEM] + name, command, folder: FOLDERS[id], stays: STAYS.includes(id) };
});

// eslint-disable-next-line no-control-regex
const plain = (text) => text.replace(/\u001b(\[[0-9;?]*[ -/]*[@-~]|\][^\u0007]*\u0007)/g, '').replaceAll('\r', '');

/** The Path that Windows gives a new window: the system folders, then what is saved for this person. */
function windowsPath() {
  const root = process.env.SystemRoot;
  let saved = '';
  try {
    const answer = execFileSync('reg.exe', ['query', 'HKCU\\Environment', '/v', 'Path'], { encoding: 'utf8' });
    saved = /REG_(?:EXPAND_)?SZ\s+(.*)/.exec(answer)?.[1].trim() ?? '';
  } catch {
    // Nothing is saved yet.
  }
  const expanded = saved.replace(/%([^%]+)%/g, (all, name) => process.env[name] ?? all);
  return [`${root}\\system32`, root, `${root}\\System32\\Wbem`, `${root}\\System32\\WindowsPowerShell\\v1.0\\`, expanded].join(';');
}

/** What a new terminal knows. The programs that GitHub has put on its machines stay out of it. */
function environment() {
  if (SYSTEM === 'windows') {
    const usual = ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'OS', 'USERNAME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
      'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'PUBLIC', 'TEMP', 'TMP', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'];
    return { ...Object.fromEntries(usual.map((name) => [name, process.env[name]]).filter(([, value]) => value)), Path: windowsPath() };
  }
  const { username } = userInfo();
  return { HOME: homedir(), USER: username, LOGNAME: username, SHELL: `/bin/${shell}`, TERM: 'xterm-256color', LANG: 'C.UTF-8', PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' };
}

/** Opens a new terminal window, pastes the lines and gives back everything it printed. */
function terminal(lines, program = shell, more = {}) {
  const options = { env: { ...environment(), ...more }, cwd: homedir(), encoding: 'utf8', timeout: 15 * 60_000, maxBuffer: 64 * 1024 * 1024 };
  let result;
  if (program === 'cmd') {
    result = spawnSync('cmd.exe', ['/d', '/q'], { ...options, input: `${lines.join('\r\n')}\r\n` });
  } else if (SYSTEM === 'windows') {
    const file = program === 'pwsh' ? 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' : 'powershell.exe';
    // GitHub's machines allow all scripts. On other computers Windows PowerShell allows none until somebody changes
    // that, and PowerShell 7 those that are on the computer already.
    const allowed = program === 'pwsh' ? 'RemoteSigned' : 'Restricted';
    result = spawnSync(file, ['-NoLogo', '-ExecutionPolicy', allowed, '-Command', '-'], { ...options, input: `${lines.join('\r\n')}\r\n` });
  } else {
    result = spawnSync(program, [SYSTEM === 'macos' ? '-lic' : '-ic', lines.join('\n')], options);
  }
  if (result.error) throw result.error;
  return plain(`${result.stdout}\n${result.stderr}`);
}

/** Where each command is found in a new terminal, and what it says when it is asked for its version. */
function look(program = shell, names = commands) {
  const ask = (name) => {
    if (program === 'cmd') return [`echo @@${name}`, `where ${name}`, `${name} --version`];
    if (SYSTEM === 'windows') return [`"@@${name}"`, `(Get-Command ${name} -ErrorAction SilentlyContinue | Select-Object -First 1).Source`, `${name} --version`];
    return [`echo "@@${name}"`, `command -v ${name}`, `${name} --version`];
  };
  const output = terminal(names.flatMap(ask), program);
  return Object.fromEntries(output.split('@@').slice(1).map((part) => {
    const [name, place = '', ...rest] = part.split('\n').map((line) => line.trim()).filter(Boolean);
    return [name, { place, says: rest.find((line) => /\d+\.\d+/.test(line)) ?? rest[0] ?? '' }];
  }));
}

/** Every folder that mise fills on this computer. */
function filledByMise() {
  if (SYSTEM === 'windows') return [path.join(process.env.LOCALAPPDATA, 'mise'), path.join(process.env.TEMP, 'mise'), ...['.config', '.local\\state'].map((folder) => path.join(homedir(), folder, 'mise'))];
  return ['.local/share', '.local/state', '.config', SYSTEM === 'macos' ? 'Library/Caches' : '.cache'].map((folder) => path.join(homedir(), folder, 'mise'));
}

const fromMise = ({ place } = { place: '' }) => /[\\/]mise[\\/](installs|shims)[\\/]/.test(place);
const report = [];
const wrong = [];
const outputs = [];

function step(name, lines, more) {
  const from = Date.now();
  const output = terminal(lines, shell, more);
  outputs.push(`${name}\n${output}`);
  console.log(`\n=== ${name}\n${lines.map((line) => `> ${line}`).join('\n')}\n${output}`);
  report.push(`${name}: ${Math.round((Date.now() - from) / 1000)} s`);
  return output;
}

function expectTools(when, program) {
  const found = look(program);
  for (const name of commands) {
    const { place, says } = found[name] ?? { place: '', says: '' };
    const good = fromMise(found[name]) && /\d+\.\d+/.test(says);
    console.log(`${good ? 'ok  ' : 'FAIL'} ${name}: ${says} (${place})`);
    if (!good) wrong.push(`${when}: ${name} ${place ? `is ${place} and says "${says}"` : 'is not there'}`);
    else if (when === 'After step 2') report.push(`  ${name}: ${says}`);
  }
}

/** Which of the apps the computer has, as the computer itself says it. */
function appsThere() {
  if (SYSTEM === 'macos') return apps.filter(({ folder }) => existsSync(`/Applications/${folder}`));
  const lines = SYSTEM === 'linux' ? ['flatpak list --user --app --columns=application']
    : apps.map(({ name }) => `winget list --exact --id ${name} --accept-source-agreements --disable-interactivity | Out-Null; if ($LASTEXITCODE -eq 0) { "${name}" }`);
  const there = new Set(terminal(lines).split('\n').map((line) => line.trim()));
  return apps.filter(({ name }) => there.has(name));
}

function expectApps(when) {
  const there = appsThere();
  for (const app of apps) {
    console.log(`${there.includes(app) ? 'ok  ' : 'FAIL'} ${app.name}`);
    if (!there.includes(app)) wrong.push(`${when}: ${app.name} is not there`);
    else if (when === 'After step 2') report.push(`  ${app.name}: is there`);
  }
  const named = apps.flatMap(({ command }) => command ?? []);
  const found = named.length ? look(shell, named) : {};
  for (const name of named) {
    const { place = '', says = '' } = found[name] ?? {};
    console.log(`${place ? 'ok  ' : 'FAIL'} ${name}: ${says} (${place})`);
    if (!place) wrong.push(`${when}: there is no command called ${name}`);
  }
}

// mise says nothing when the program that installs the apps is missing.
const installer = { windows: 'winget', linux: 'flatpak' }[SYSTEM];
if (apps.length && installer && !/\d+\.\d+/.test(terminal([`${installer} --version`]))) {
  report.push(`Apps were not tried: this computer has no ${installer}.`);
  apps = [];
}
const all = [...tools, ...apps];

step('Step 1', getMise(SYSTEM, { shell, isArm: process.arch === 'arm64' }));
step('Step 2', getTools(all));
expectTools('After step 2');
expectApps('After step 2');
if (SYSTEM === 'windows') expectTools('In Command Prompt', 'cmd');

const again = step('Step 2 again', getTools(all));
if (/ERROR/.test(again)) wrong.push('Step 2 cannot be pasted twice');
step('Update', updateTools(all));
expectTools('After updating');
expectApps('After updating');

// Some of these lines ask first. Nobody is here to answer, so they are told not to.
const quiet = { winget: '--silent', flatpak: '--assumeyes' };
step('Remove', removeTools(all).map((line) => `${line} ${quiet[line.split(' ')[0]] ?? ''}`.trim()), { MISE_YES: '1' });
const left = look();
for (const name of commands) if (fromMise(left[name])) wrong.push(`After removing: ${name} is still at ${left[name].place}`);
if (apps.length) for (const { name, stays } of appsThere()) if (!stays) wrong.push(`After removing: ${name} is still there`);

// Both ways to delete mise ask first. Nobody is here to answer, so one gets "A" for "Yes to All" and the other a setting.
step('Two tools again', getTools(tools.slice(0, 2)));
step('Remove mise', [...removeMise(SYSTEM), ...(SYSTEM === 'windows' ? ['A'] : [])], { MISE_YES: '1' });
if (/\d+\.\d+\.\d+ /.test(terminal(['mise --version']))) wrong.push('After removing mise: it still starts');
for (const folder of filledByMise()) if (existsSync(folder)) wrong.push(`After removing mise: ${folder} is still there`);

const title = `${SYSTEM} on ${process.arch}, ${shell}, ${kit} kit`;
const said = outputs.join('\n').split('\n').filter((line) => /ERROR|WARN|not recognized|not found|denied/i.test(line)).slice(0, 12);
const text = [...report, ...(wrong.length ? ['', 'Wrong:', ...wrong.map((line) => `- ${line}`)] : []), ...(said.length ? ['', 'Said:', ...said] : [])].join('\n');
console.log(`\n${title}\n${text}`);
if (process.env.GITHUB_ACTIONS) console.log(`::${wrong.length ? 'error' : 'notice'} title=${title}::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${text}\n\`\`\`\n`);
if (wrong.length) process.exitCode = 1;
