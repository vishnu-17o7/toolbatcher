// Does what a person does with the page, on a real computer: pastes step 1 into a terminal, opens a new one,
// pastes step 2, reads whether everything is there, opens another one and tries every tool. Then pastes step 2 again,
// updates, removes the tools, gets two of them back and at last removes mise with everything it has.
//
// A download breaks off now and then. So what is not there gets a second try, as the page tells people to do. Whatever
// works then passes with a warning: once is bad luck, but every day is a fault.
//
//   node jobs/check-setup.mjs --shell zsh [--kit starter] [--apps]
//
// With --apps a few apps from winget, Homebrew's list or Flathub are part of the setup, and on Windows a tool that needs
// Microsoft's C++ runtime, which is taken away before. Somebody who is no administrator only gets the apps that need
// none, and somebody whose folder has a name that some tools cannot cope with ticks the box for that. This changes the
// computer it runs on, so it is meant for the throwaway machines on GitHub.

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { NOT_THERE, OWN_FOLDER, checkTools, getMise, getTools, nameThere, removeMise, removeTools, updateTools } from '../src/core/commands.js';
import { STORES, isFromStore } from '../src/core/names.js';
import { compareVersions } from './lib/conda-version.mjs';
import { SYSTEM, newWindow, ordinaryCodePage, ticksTheBox } from './lib/new-window.mjs';

const ALSO = { node: ['npm'], python: ['pip'] };
const { values: { shell, kit, apps: withApps } } = parseArgs({ options: { shell: { type: 'string' }, kit: { type: 'string', default: 'starter' }, apps: { type: 'boolean', default: false } } });

const read = async (file) => JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), 'utf8'));
const known = new Map((await read('tools.json')).tools.map((tool) => [tool.id, tool]));
const tools = (await read('kits.json')).find(({ id }) => id === kit).tools.map((id) => ({ id })).filter(({ id }) => !isFromStore(id));
const commands = tools.flatMap(({ id }) => [known.get(id).command, ...(ALSO[id] ?? [])]);

/** "PHP.PHP.*" stands for PHP.PHP.8.5, PHP.PHP.8.6 and so on: a package for each line of versions. */
const EACH_LINE = '.*';
/** What a Mac calls the apps that are tried: one comes as a plain folder, one as a disk image, one has an installer. */
const FOLDERS = { 'winget:Microsoft.VisualStudioCode': 'Visual Studio Code.app', 'winget:VideoLAN.VLC': 'VLC.app', 'winget:Zoom.Zoom': 'zoom.us.app' };
/** mise never removes an app with an installer from a Mac, and the page says so. */
const NOT_REMOVED = SYSTEM === 'macos' ? ['winget:Zoom.Zoom'] : [];
/** What no computer on GitHub has, and nobody installs here. */
const ABSENT = { tool: 'conda:hyperfine', app: { windows: 'winget:GIMP.GIMP.3', macos: 'brew-cask:gimp', linux: 'flatpak-user:org.gimp.GIMP' }[SYSTEM] };
/** Shares its name with another package on winget, as PHP does with all of its lines. Older versions of winget do not find it again. */
const SHARED = 'winget:GodotEngine.GodotEngine';
/** Does not start on Windows without Microsoft's C++ runtime, so the page puts that in front of it. */
const NEEDY = 'conda:dust';
const [RUNTIME] = known.get(NEEDY).needs.windows;
/** Its files, but not those with clr0400 in their name: they are .NET's own, and every Windows has them. */
const RUNTIME_FILES = /^(vcruntime|msvcp|concrt|vccorlib|vcomp)140(?!.*clr0400).*\.dll$/i;
/** Windows asks nobody on GitHub's machines. Elsewhere these three do not get past its question without an administrator. */
const FOR_ADMINISTRATORS = [RUNTIME, 'winget:VideoLAN.VLC', 'conda:google-cloud-sdk'];
const isAdministrator = SYSTEM !== 'windows' || execFileSync('whoami.exe', ['/groups'], { encoding: 'utf8' }).includes('S-1-16-12288');
/** Linux gets only one, because each needs hundreds of megabytes. Windows also gets the tools that only winget has for it. */
const TRIED = { windows: ['winget:Microsoft.VisualStudioCode', 'winget:VideoLAN.VLC', SHARED, RUNTIME], macos: Object.keys(FOLDERS), linux: ['winget:VideoLAN.VLC'] }[SYSTEM];
const isTried = ({ id, winget }) => withApps && (TRIED.includes(id) || (SYSTEM === 'windows' && winget)) && (isAdministrator || !FOR_ADMINISTRATORS.includes(id));
let apps = [...known.values()].filter(isTried).map(({ id, command, note, cask, flatpak, stays, winget = id.slice(STORES.windows.length) }) => {
  const name = { windows: winget, macos: cask, linux: flatpak }[SYSTEM];
  // Where PowerShell keeps a word for itself, the page says what to type instead. It also does so where winget cannot
  // make a command of that name: "If btop is not found, type btop4win." An administrator gets both.
  const [, condition, instead] = (command && SYSTEM === 'windows' && note?.windows?.match(/(If .*)?type (\S*\w)/)) || [];
  return { name, command: instead && !(condition && isAdministrator) ? instead : command, folder: FOLDERS[id], stays, isLeft: stays || NOT_REMOVED.includes(id), hidden: SYSTEM === 'windows' && (id === SHARED || name.endsWith(EACH_LINE)) };
});

// eslint-disable-next-line no-control-regex
const plain = (text) => text.replace(/\u001b(\[[0-9;?]*[ -/]*[@-~]|\][^\u0007]*\u0007)/g, '').replaceAll('\r', '');

const ownFolder = ticksTheBox(homedir());
ordinaryCodePage();

/**
 * What Windows has saved for every new window, for the whole computer and for this person. It comes in base64, because
 * PowerShell prints letters such as ë in a code page that Node does not know.
 */
function saved() {
  const asked = [['Path', 'Machine'], ['Path', 'User'], ['MISE_DATA_DIR', 'User']].map(([name, whose]) => `[Environment]::GetEnvironmentVariable('${name}', '${whose}')`);
  const answer = execFileSync('powershell.exe', ['-NoProfile', '-Command', `[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]::Join([string][char]10, [string[]]@(${asked.join(', ')}))))`], { encoding: 'latin1' });
  const [forAll, forOne, data] = Buffer.from(answer, 'base64').toString('utf8').split('\n');
  return { forAll: forAll.split(';').filter(Boolean), forOne: forOne.split(';').filter(Boolean), data };
}

/** The programs that GitHub has put on the computer. What comes to this list later is from an installer that is tried here. */
const fromGitHub = new Set(SYSTEM === 'windows' ? saved().forAll : []);

function environment() {
  if (SYSTEM !== 'windows') return newWindow({ shell, folders: ['/usr/local/bin'] });
  const { forAll, forOne, data } = saved();
  return { ...newWindow({ folders: [...forAll.filter((folder) => !fromGitHub.has(folder)), ...forOne] }), ...(data && { MISE_DATA_DIR: data }) };
}

/** The slowest computers have needed almost 11 minutes for step 2. */
const MINUTES = 20;

/**
 * Opens a new terminal window, pastes the lines and gives back what it printed, the errors apart from the rest. It
 * prints into files, because an app that was started by its installer would keep a pipe open for as long as it runs.
 */
function terminal(lines, program = shell, more = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'terminal-'));
  const files = ['out', 'errors'].map((name) => path.join(folder, name));
  const open = files.map((file) => openSync(file, 'a'));
  // A shell that somebody types into only ends when it is made to.
  const options = { env: { ...environment(), ...more }, cwd: homedir(), stdio: ['pipe', ...open], timeout: MINUTES * 60_000, killSignal: 'SIGKILL' };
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
  open.forEach(closeSync);
  const [out, errors] = files.map((file) => plain(readFileSync(file, 'utf8')));
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // An app that is still running holds on to them.
  }
  if (result.error) {
    // What hangs would also stop the next steps, so this is the end. The last words say how far it came.
    console.log(`\n=== Stopped\n${lines.map((line) => `> ${line}`).join('\n')}\n${out}\n${errors}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=${SYSTEM}, ${shell}::Not done after ${MINUTES} minutes (${result.error.code}): ${lines.join(' ; ').slice(0, 300)}%0A${`${out}\n${errors}`.trim().split('\n').slice(-15).join('%0A')}`);
    throw result.error;
  }
  return { out, errors };
}

/** Where each command is found in a new terminal, and what it says when it is asked for its version. */
function look(program = shell, names = commands) {
  const ask = (name) => {
    if (program === 'cmd') return [`echo @@${name}`, `where ${name}`, `${name} --version 2>&1`];
    if (SYSTEM === 'windows') return [`"@@${name}"`, `(Get-Command ${name} -ErrorAction SilentlyContinue | Select-Object -First 1).Source`, `${name} --version 2>&1 | ForEach-Object { "$_" }`];
    return [`echo "@@${name}"`, `command -v ${name}`, `${name} --version 2>&1`];
  };
  const { out, errors } = terminal(names.flatMap(ask), program);
  if (errors.trim()) console.log(errors);
  // Command Prompt repeats the folder it is in before every answer.
  return Object.fromEntries(out.replace(/^(?:[A-Z]:\\[^>\n]*>)+/gm, '').split('@@').slice(1).map((part) => {
    const [name, place = '', ...rest] = part.split('\n').map((line) => line.trim()).filter(Boolean);
    return [name, { place, says: rest.find((line) => /\d+\.\d+/.test(line)) ?? rest[0] ?? '' }];
  }));
}

/** Every folder that mise fills on this computer. */
function filledByMise() {
  if (SYSTEM === 'windows') return [...(ownFolder ? [OWN_FOLDER] : []), path.join(process.env.LOCALAPPDATA, 'mise'), path.join(process.env.TEMP, 'mise'), ...['.config', '.local\\state'].map((folder) => path.join(homedir(), folder, 'mise'))];
  return ['.local/share', '.local/state', '.config', SYSTEM === 'macos' ? 'Library/Caches' : '.cache'].map((folder) => path.join(homedir(), folder, 'mise'));
}

const fromMise = ({ place } = { place: '' }) => /[\\/]mise[\\/](installs|shims)[\\/]/.test(place);
const report = [];
const wrong = [];
const outputs = [];

function step(name, lines, more) {
  const from = Date.now();
  const { out, errors } = terminal(lines, shell, more);
  const output = `${out}\n${errors}`;
  outputs.push(`${name}\n${output}`);
  console.log(`\n=== ${name}\n${lines.map((line) => `> ${line}`).join('\n')}\n${output}`);
  report.push(`${name}: ${Math.round((Date.now() - from) / 1000)} s`);
  return output;
}

const secondTries = [];

function secondTry(what, lines) {
  secondTries.push(what);
  return step(`Second try for ${what}`, lines);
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

/** What the last lines of step 2 say about everything that was to be installed. */
function lastWords(output) {
  const lines = output.split('\n').map((line) => line.trim());
  const ofTool = ({ id }) => lines.findLast((line) => line.startsWith(`mise ${id}@`) && line.includes('⇢')) ?? `nothing about ${id}`;
  const ofApp = ({ name }) => lines.findLast((line) => line.split(/\s+/)[1] === name) ?? `nothing about ${name}`;
  return [
    ...tools.map((item) => ({ item, says: ofTool(item), isThere: ofTool(item).endsWith('already installed') })),
    ...apps.map((item) => ({ item, says: ofApp(item), isThere: /\sinstalled( \(.+\))?$/.test(ofApp(item)) })),
  ];
}

/** People go by these lines, so they have to be right. */
function expectAnswers(output) {
  for (const { item: { hidden }, says, isThere } of lastWords(output)) {
    if (!isThere) (hidden ? report : wrong).push(`${hidden ? '  ' : ''}Step 2 ends with: ${says}`);
  }
}

/** What is not there by these lines. A "hidden" app can be there all the same, so for those the computer is asked. */
function notThere(output) {
  const missing = lastWords(output).filter(({ isThere }) => !isThere).map(({ item }) => item);
  const there = missing.some(({ hidden }) => hidden) ? appsThere() : [];
  return all.filter((item) => missing.includes(item) && !(item.hidden && there.includes(item)));
}

/** Which of the apps the computer has, as the computer itself says it. Any of its names on winget will do. */
function appsThere(names = ({ name, hidden }) => [`${name} --exact`, ...(hidden ? [nameThere(name)] : [])]) {
  if (SYSTEM === 'macos') return apps.filter(({ folder }) => existsSync(`/Applications/${folder}`));
  const lines = SYSTEM === 'linux' ? ['flatpak list --user --app --columns=application']
    : apps.map((app) => `if (${names(app).map((id) => `$(winget list --id ${id} --accept-source-agreements --disable-interactivity | Out-Null; $LASTEXITCODE -eq 0)`).join(' -or ')}) { "${app.name}" }`);
  const there = new Set(terminal(lines).out.split('\n').map((line) => line.trim()));
  return apps.filter(({ name }) => there.has(name));
}

/** Some uninstallers go on after winget has said that they are done, so the apps get a minute to go. */
async function appsLeft() {
  const toGo = () => appsThere().filter(({ isLeft }) => !isLeft);
  let left = toGo();
  for (let tries = 0; left.length && tries < 6; tries++) {
    await sleep(10_000);
    left = toGo();
  }
  return left;
}

/** Every open window with the command behind it. The title alone can be "Installer Language", whatever is removed. */
function openWindows() {
  if (SYSTEM !== 'windows') return [];
  const ask = 'Get-Process | Where-Object MainWindowTitle | ForEach-Object { "$($_.MainWindowTitle) ($((Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine))" }';
  return plain(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ask], { encoding: 'utf8' })).split('\n').map((line) => line.trim()).filter(Boolean);
}

function expectApps(when) {
  const there = appsThere();
  if (SYSTEM === 'windows' && there.length < apps.length) console.log(terminal(['winget list --accept-source-agreements --disable-interactivity']).out);
  for (const app of apps) {
    console.log(`${there.includes(app) ? 'ok  ' : 'FAIL'} ${app.name}`);
    if (!there.includes(app)) wrong.push(`${when}: ${app.name} is not there`);
    else if (when === 'After step 2') report.push(`  ${app.name}: is there`);
  }
  const named = apps.flatMap(({ command }) => command ?? []);
  const found = named.length ? look(shell, named) : {};
  for (const name of named) {
    const { place = '', says = '' } = found[name] ?? {};
    const good = place && /\d+\.\d+/.test(says);
    console.log(`${good ? 'ok  ' : 'FAIL'} ${name}: ${says} (${place})`);
    if (!good) wrong.push(`${when}: ${place ? `${name} is ${place} and says "${says}"` : `there is no command called ${name}`}`);
    else if (when === 'After step 2') report.push(`  ${name}: ${says}`);
  }
  if (there.some(({ name }) => STORES.windows + name === SHARED)) {
    // It has no command that everybody gets, so the page says to press Tab.
    const place = terminal(['(Get-Command (TabExpansion2 godot 5).CompletionMatches[0].CompletionText).Source']).out.trim();
    console.log(`godot and Tab: ${place}`);
    if (!/\\godot[^\\]*\.exe$/i.test(place)) wrong.push(`${when}: godot and Tab give ${place || 'nothing'}`);
  }
}

// mise says nothing when the program that installs the apps is missing.
const installer = { windows: 'winget', linux: 'flatpak' }[SYSTEM];
if (apps.length && installer && !/\d+\.\d+/.test(terminal([`${installer} --version`]).out)) {
  report.push(`Apps were not tried: this computer has no ${installer}.`);
  apps = [];
}
// winget itself knows the newest line of versions.
for (const app of apps.filter(({ name }) => name.endsWith(EACH_LINE))) {
  const start = app.name.slice(0, -EACH_LINE.length);
  const { out } = terminal([`winget search --id ${start} --source winget --accept-source-agreements --disable-interactivity`]);
  const lines = [...out.matchAll(new RegExp(`(?<=\\s)${start.replaceAll('.', '\\.')}\\.(\\d+(?:\\.\\d+)*)(?=\\s)`, 'g'))].map(([, line]) => line).sort(compareVersions);
  app.name = lines.length ? `${start}.${lines.at(-1)}` : start;
}
for (const app of apps) app.id = STORES[SYSTEM] + app.name;
const runtime = apps.find(({ id }) => id === RUNTIME);
if (runtime) {
  tools.push({ id: NEEDY });
  commands.push(known.get(NEEDY).command);
  step('Take the C++ runtime away', [`winget uninstall --exact --id ${runtime.name} --silent --accept-source-agreements --disable-interactivity`]);
  // Visual Studio shares its files, so they are still there. Without them step 2 has to bring them.
  const folder = path.join(process.env.SystemRoot, 'System32');
  for (const file of readdirSync(folder).filter((name) => RUNTIME_FILES.test(name))) {
    renameSync(path.join(folder, file), path.join(folder, `${file}.away`));
    report.push(`  took ${file} away`);
  }
}
// What other tools need comes first, as on the page.
const all = [...apps.filter(({ stays }) => stays), ...tools, ...apps.filter(({ stays }) => !stays)];

const miseStarts = () => /\d+\.\d+\.\d+ /.test(terminal(['mise --version']).out);

const first = getMise(SYSTEM, { shell, isArm: process.arch === 'arm64', ownFolder });
step('Step 1', first);
if (!miseStarts()) secondTry('step 1', first);
if (ownFolder) {
  // Somebody else on the computer must not be able to put programs into the folder, nor to make it before.
  const rights = execFileSync('icacls.exe', [OWN_FOLDER], { encoding: 'latin1' }).split('\n').filter((line) => line.includes(':(')).map((line) => line.trim());
  console.log(rights.join('\n'));
  if (rights.length === 1 && rights[0].endsWith(':(OI)(CI)(F)')) report.push(`  only this person may change ${OWN_FOLDER}`);
  else wrong.push(`Not only this person may change ${OWN_FOLDER}`);
  const twice = terminal([`${first[0]}; "went" + " on"`]);
  console.log(`Once more: ${twice.out}\n${twice.errors}`);
  if (twice.out.includes('went on')) wrong.push(`Step 1 takes a ${OWN_FOLDER} that is there already`);
}
let pasted = step('Step 2', [...getTools(all), ...checkTools(all)]);
const late = notThere(pasted);
if (late.length) pasted = secondTry(late.map(({ id }) => id).join(', '), [...getTools(late), ...checkTools(all)]);
expectAnswers(pasted);
expectTools('After step 2');
expectApps('After step 2');
if (SYSTEM === 'windows') expectTools('In Command Prompt', 'cmd');
// Once winget does find these by their usual name, the page needs no other line for them.
if (SYSTEM === 'windows') for (const { name } of appsThere(({ name }) => [`${name} --exact`]).filter(({ hidden }) => hidden)) report.push(`  winget finds ${name} by its usual name after all`);

let again = step('Step 2 again', getTools(all));
if (/ERROR/.test(again)) again = secondTry('step 2 again', getTools(all));
if (/ERROR/.test(again)) wrong.push('Step 2 cannot be pasted twice');
step('Update', updateTools(all));
expectTools('After updating');
expectApps('After updating');

// Some of these lines ask first. Nobody is here to answer, so they are told not to.
const quiet = { winget: '--silent', flatpak: '--assumeyes' };
step('Remove', removeTools(all).map((line) => `${line} ${quiet[line.split(' ')[0]] ?? ''}`.trim()), { MISE_YES: '1' });
const left = look();
for (const name of commands) if (fromMise(left[name])) wrong.push(`After removing: ${name} is still at ${left[name].place}`);
const stuck = apps.length ? await appsLeft() : [];
const kept = apps.length ? appsThere() : [];
for (const app of apps) if (app.isLeft && !kept.includes(app)) wrong.push(`After removing: ${app.name} is gone, although the page says that it stays`);
if (stuck.length) {
  const windows = openWindows();
  console.log(`Open windows:\n${windows.join('\n')}`);
  for (const { name } of stuck) {
    // With nobody here to click, that is as far as it goes. A person sees the window.
    const words = name.toLowerCase().split('.').filter((word) => /[a-z]{3}/.test(word));
    const waiting = windows.find((title) => words.some((word) => title.toLowerCase().includes(word)));
    if (waiting) report.push(`  ${name} waits for a click in a window of its own: ${waiting}`);
    else wrong.push(`After removing: ${name} is still there`);
  }
}

// The page tells people which words to look for.
const absent = [{ id: ABSENT.tool }, ...(apps.length ? [{ id: ABSENT.app }] : [])];
const answers = step('What is not there', [...(apps.length ? [`mise bootstrap packages use -g --yes --no-install ${ABSENT.app}`] : []), ...checkTools(absent)]);
for (const { id } of absent) {
  const words = id === ABSENT.app ? NOT_THERE.app : NOT_THERE.tool;
  if (!answers.split('\n').some((line) => line.trim().endsWith(words))) wrong.push(`mise does not say "${words}" about ${id}`);
}

// Both ways to delete mise ask first. Nobody is here to answer, so one gets "A" for "Yes to All" and the other a setting.
step('Two tools again', getTools(tools.slice(0, 2)));
step('Remove mise', [...removeMise(SYSTEM, { ownFolder }), ...(SYSTEM === 'windows' ? ['A'] : [])], { MISE_YES: '1' });
if (miseStarts()) wrong.push('After removing mise: it still starts');
for (const folder of filledByMise()) if (existsSync(folder) && (folder !== OWN_FOLDER || readdirSync(folder).length)) wrong.push(`After removing mise: ${folder} is still there`);
if (ownFolder && !existsSync(OWN_FOLDER)) wrong.push(`After removing mise: ${OWN_FOLDER} is gone, so somebody else could make it`);
// The page says that some folders stay listed.
if (SYSTEM === 'windows') report.push(...saved().forOne.map((folder) => `  still in Path: ${folder}`));

const title = `${SYSTEM} on ${process.arch}, ${shell}, ${kit} kit${isAdministrator ? '' : `, as ${userInfo().username}`}`;
const said = outputs.join('\n').split('\n').filter((line) => /ERROR|WARN|not recognized|not found|denied/i.test(line)).slice(0, 12);
const text = [...report, ...(wrong.length ? ['', 'Wrong:', ...wrong.map((line) => `- ${line}`)] : []), ...(said.length ? ['', 'Said:', ...said] : [])].join('\n');
console.log(`\n${title}\n${text}`);
const passed = secondTries.length ? 'warning' : 'notice';
if (process.env.GITHUB_ACTIONS) console.log(`::${wrong.length ? 'error' : passed} title=${title}::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${text}\n\`\`\`\n`);
if (wrong.length) process.exitCode = 1;
