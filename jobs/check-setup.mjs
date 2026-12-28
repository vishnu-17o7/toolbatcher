// Does what a person does with the page, on a real computer: pastes step 1 into a terminal, opens a new one,
// pastes step 2, opens another one and tries every tool. Then pastes step 2 again, updates, removes the tools and
// at last removes mise.
//
//   node jobs/check-setup.mjs --shell zsh [--kit starter]
//
// This changes the computer it runs on, so it is meant for the throwaway machines on GitHub.

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { parseArgs } from 'node:util';
import { getMise, getTools, removeMise, removeTools, updateTools } from '../src/core/commands.js';

const SYSTEM = { linux: 'linux', darwin: 'macos', win32: 'windows' }[process.platform];
const ALSO = { node: ['npm'], python: ['pip'] };
const { values: { shell, kit } } = parseArgs({ options: { shell: { type: 'string' }, kit: { type: 'string', default: 'starter' } } });

const read = async (file) => JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), 'utf8'));
const known = new Map((await read('tools.json')).tools.map((tool) => [tool.id, tool]));
const tools = (await read('kits.json')).find(({ id }) => id === kit).tools.map((id) => ({ id })).filter(({ id }) => !id.startsWith('manual:'));
const commands = tools.flatMap(({ id }) => [known.get(id).command, ...(ALSO[id] ?? [])]);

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
    const path = program === 'pwsh' ? 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' : 'powershell.exe';
    // Scripts are switched off on Windows until somebody allows them, so they are switched off here too.
    result = spawnSync(path, ['-NoLogo', '-ExecutionPolicy', 'Restricted', '-Command', '-'], { ...options, input: `${lines.join('\r\n')}\r\n` });
  } else {
    result = spawnSync(program, [SYSTEM === 'macos' ? '-lic' : '-ic', lines.join('\n')], options);
  }
  if (result.error) throw result.error;
  return plain(`${result.stdout}\n${result.stderr}`);
}

/** Where each command is found in a new terminal, and what it says when it is asked for its version. */
function look(program = shell) {
  const ask = (name) => {
    if (program === 'cmd') return [`echo @@${name}`, `where ${name}`, `${name} --version`];
    if (SYSTEM === 'windows') return [`"@@${name}"`, `(Get-Command ${name} -ErrorAction SilentlyContinue | Select-Object -First 1).Source`, `${name} --version`];
    return [`echo "@@${name}"`, `command -v ${name}`, `${name} --version`];
  };
  const output = terminal(commands.flatMap(ask), program);
  return Object.fromEntries(output.split('@@').slice(1).map((part) => {
    const [name, place = '', ...rest] = part.split('\n').map((line) => line.trim()).filter(Boolean);
    return [name, { place, says: rest.find((line) => /\d+\.\d+/.test(line)) ?? rest[0] ?? '' }];
  }));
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

const chosen = SYSTEM === 'windows' ? undefined : shell;
step('Step 1', getMise(SYSTEM, chosen));
step('Step 2', getTools(tools));
expectTools('After step 2');
if (SYSTEM === 'windows') expectTools('In Command Prompt', 'cmd');

const again = step('Step 2 again', getTools(tools));
if (/ERROR/.test(again)) wrong.push('Step 2 cannot be pasted twice');
step('Update', updateTools());
expectTools('After updating');

step('Remove', removeTools(tools));
const left = look();
for (const name of commands) if (fromMise(left[name])) wrong.push(`After removing: ${name} is still at ${left[name].place}`);

// mise asks before it deletes itself. Nobody is here to answer, so the answer comes from a setting.
step('Remove mise', removeMise(), { MISE_YES: '1' });
if (/\d+\.\d+\.\d+ /.test(terminal(['mise --version']))) wrong.push('After removing mise: it still starts');

const title = `${SYSTEM}, ${shell}, ${kit} kit`;
const said = outputs.join('\n').split('\n').filter((line) => /ERROR|WARN|not recognized|not found|denied/i.test(line)).slice(0, 12);
const text = [...report, ...(wrong.length ? ['', 'Wrong:', ...wrong.map((line) => `- ${line}`)] : []), ...(said.length ? ['', 'Said:', ...said] : [])].join('\n');
console.log(`\n${title}\n${text}`);
if (process.env.GITHUB_ACTIONS) console.log(`::${wrong.length ? 'error' : 'notice'} title=${title}::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${text}\n\`\`\`\n`);
if (wrong.length) process.exitCode = 1;
