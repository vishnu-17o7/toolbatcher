// Installs popular tools one by one, each with a clean mise of its own, and runs them.
//
//   node jobs/check-tools.mjs [--part 1/4] [--at-once 4] [--only conda]      after npm run packages
//   node jobs/check-tools.mjs --beside-apps      only the tools that need something from winget, which is there by now
//   node jobs/check-tools.mjs --plan      prints what the page gives people for each kind of computer
//
// A tool passes when a person who types the command written down for it in data/tools.json gets this very tool and it
// starts, with nothing around it that an ordinary computer does not have. Being installed is not enough: some packages
// install fine and add no command at all. TOOLBATCHER_PLAN can hold the plan for this computer, so that the package
// list is made only once. TOOLBATCHER_PERSON is the name of somebody who has such a computer, because their own
// folder is called like that. Apps are not tried here but in check-setup.mjs, because they go onto the computer itself
// and not into a folder of mise.

import { execFile } from 'node:child_process';
import { appendFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { byId, popularTools } from '../src/core/catalog.js';
import { OWN_FOLDER, SOURCES, WAIT_DAYS, toInstall } from '../src/core/commands.js';
import { COMPUTERS, computerWith } from '../src/core/list.js';
import { CONDA_FORGE, isFromStore, writeTool } from '../src/core/names.js';
import { entryFor, readyItems, resolve } from '../src/core/setup.js';
import { eachOf } from './lib/mise.mjs';
import { SYSTEM, newWindow, ordinaryCodePage, ticksTheBox } from './lib/new-window.mjs';

const start = promisify(execFile);
/** Runs a program to its end. One that takes too long is stopped for good, because whatever hangs may not listen. */
const run = (file, words, options) => start(file, words, { killSignal: 'SIGKILL', ...options });
const COMPUTER = computerWith(SYSTEM, process.arch);
const VERSION_QUESTIONS = [['--version'], ['version'], ['-version'], ['-V'], ['-v'], ['-ver'], ['--help']];

const { values } = parseArgs({
  options: {
    'part': { type: 'string', default: '1/1' },
    'at-once': { type: 'string', default: '3' },
    'only': { type: 'string' },
    'beside-apps': { type: 'boolean', default: false },
    'plan': { type: 'boolean', default: false },
  },
});

const read = async (file) => JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));

const written = await read('data/tools.json');

/**
 * Every tool that somebody with this computer can pick, with the last words of the lines that the page gives them: its
 * own comes last, after what it needs.
 */
async function planFor(computers) {
  const tools = popularTools(written, await read('public/data/popular.json'));
  const known = byId(tools);
  return Object.fromEntries(computers.map((computer) => {
    const plans = tools.map((tool) => ({ tool, items: readyItems(resolve({ tools: [entryFor(tool)] }, known, computer, { complete: true })) }))
      .filter(({ tool, items }) => items.at(-1)?.tool === tool && !isFromStore(items.at(-1).get.id));
    return [computer, Object.fromEntries(plans.map(({ tool, items }) => [tool.id, items.map((item) => writeTool(toInstall(item)))]))];
  }));
}

if (values.plan) {
  console.log(JSON.stringify(await planFor(COMPUTERS)));
  process.exit();
}

const mise = process.env.TOOLBATCHER_MISE ?? 'mise';
const person = process.env.TOOLBATCHER_PERSON || 'tool';
const plan = process.env.TOOLBATCHER_PLAN ? JSON.parse(process.env.TOOLBATCHER_PLAN) : (await planFor([COMPUTER]))[COMPUTER];
const [part, parts] = values.part.split('/').map(Number);
const chosen = written.tools
  .filter(({ id }) => plan[id] && plan[id].some(isFromStore) === values['beside-apps'] && (!values.only || plan[id].at(-1).startsWith(`${values.only}:`)))
  .filter((_, index) => index % parts === part - 1);
ordinaryCodePage();

// eslint-disable-next-line no-control-regex
const linesOf = (text) => String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
const firstLine = (text) => linesOf(text)[0] ?? '';

/** The line that says what went wrong. A warning about a download that was tried again does not. */
function reason(error) {
  if (error.killed) return 'it took too long';
  const lines = linesOf(error.stderr || error.stdout || error.message).filter((line) => !line.includes('WARN'));
  return lines.find((line) => /ERROR|✗/.test(line)) ?? lines.find((line) => /(error|failed|cannot|could ?n[o’']t)\b/i.test(line)) ?? firstLine(error.message);
}

/** Windows gives this number, 0xC0000135, when a program does not start because a file such as vcruntime140.dll is missing. */
const NO_DLL = 0xC0000135;

/** What a program said and how it ended. Some that do not start say nothing at all, and of one that hung the last words count. */
function whole({ code, signal, killed, stdout = '', stderr = '' }) {
  const said = linesOf(`${stdout}\n${stderr}`);
  if (killed) return ['took too long and was stopped. It ended with:', ...said.slice(-20)].join('\n     ');
  const ended = code >>> 0 === NO_DLL ? 'a DLL that it needs is missing' : `ended with ${code ?? signal}`;
  return [ended, ...said].slice(0, 20).join('\n     ');
}

/** A path without links and without the short names of Windows, so that two ways to write one place are equal. */
const real = (file) => realpath(file).catch(() => '');

/** The words that PowerShell keeps for itself, such as wget. They count before any program. */
const words = new Set();
if (SYSTEM === 'windows') {
  const { stdout } = await run('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', '(Get-Alias).Name; (Get-ChildItem function:).Name'], { env: newWindow() });
  for (const word of linesOf(stdout)) words.add(word.toLowerCase());
}

/** What a person has to type on this computer. Where PowerShell is in the way, the page says to put .exe behind it. */
const typed = ({ command, note }) => [command, ...(SYSTEM === 'windows' ? (note?.windows?.match(/\S+\.exe/g) ?? []).map((name) => name.slice(0, -4)) : [])];

/** Why a person on Windows would get something else than this tool. */
async function inTheWay({ command, note }, home) {
  if (SYSTEM !== 'windows') return undefined;
  const own = await run('where.exe', [command], { env: newWindow(), cwd: home }).then(({ stdout }) => firstLine(stdout), () => '');
  if (own) return `Windows starts its own ${own}`;
  return words.has(command.toLowerCase()) && !note?.windows?.includes(`${command}.exe`) ? `PowerShell keeps the word ${command} for itself, and the page does not say so` : undefined;
}

async function starts(env, home, command) {
  let first;
  // Ask mise for the place first: the system may have a program of this name already.
  const place = await run(mise, ['which', command], { env, cwd: home, timeout: 60_000 }).then(({ stdout }) => real(stdout.trim()), () => '');
  const its = await Promise.all([home, env.MISE_DATA_DIR].map(real));
  if (!its.some((folder) => folder && place.startsWith(folder))) return { ok: false, says: `there is no command called ${command}` };
  // People on Windows start the stand-in that mise puts on their Path. Elsewhere mise is part of the shell.
  const [file, ...before] = SYSTEM === 'windows' ? [path.join(env.MISE_DATA_DIR, 'shims', `${command}.exe`)] : [mise, 'exec', '--', command];
  for (const question of VERSION_QUESTIONS) {
    try {
      const { stdout, stderr } = await run(file, [...before, ...question], { env, cwd: home, timeout: 60_000 });
      return { ok: true, says: firstLine(stdout) || firstLine(stderr), place };
    } catch (error) {
      first ??= error;
    }
  }
  return { ok: false, says: reason(first), all: whole(first) };
}

async function check(tool, ownFolder = ticksTheBox(person)) {
  const home = await mkdtemp(path.join(tmpdir(), `${person}-`));
  const data = ownFolder ? await mkdtemp(`${OWN_FOLDER}-`) : path.join(home, 'data');
  const folders = SYSTEM === 'windows' ? [path.join(data, 'shims'), path.dirname(mise)] : [];
  const env = { ...newWindow({ folders }), ...(SYSTEM !== 'windows' && { HOME: home }), MISE_DATA_DIR: data, MISE_MINIMUM_RELEASE_AGE: `${WAIT_DAYS}d`, MISE_ENABLE_BACKENDS: SOURCES.join(','), MISE_YES: '1' };
  for (const kind of ['CACHE', 'STATE', 'CONFIG']) env[`MISE_${kind}_DIR`] = path.join(home, kind.toLowerCase());
  // Rust and .NET go into folders that mise shares with the rest of the computer, unless it is told otherwise.
  for (const kind of ['CARGO_HOME', 'RUSTUP_HOME', 'DOTNET_ROOT']) env[`MISE_${kind}`] = path.join(home, kind.toLowerCase());
  // The key for GitHub only raises the number of questions mise may ask there. The tools never see it.
  const key = process.env.MISE_GITHUB_TOKEN;
  const began = Date.now();
  const result = { id: plan[tool.id].at(-1), installed: false, works: false, says: '' };
  try {
    for (const name of plan[tool.id].filter((id) => !isFromStore(id))) await run(mise, ['use', '-g', name], { env: key ? { ...env, MISE_GITHUB_TOKEN: key } : env, cwd: home, timeout: 10 * 60_000, maxBuffer: 32 * 1024 * 1024 });
    result.installed = true;
    for (const command of typed(tool)) {
      const { ok, says, all, place } = await starts(env, home, command);
      Object.assign(result, { works: ok, says: (ok && result.says) || says, all, place });
      if (!ok) break;
    }
    const other = await inTheWay(tool, home);
    if (other) Object.assign(result, { works: false, says: other });
  } catch (error) {
    Object.assign(result, { says: reason(error), all: whole(error) });
  }
  result.says = result.says.slice(0, 200);
  result.seconds = Math.round((Date.now() - began) / 1000);
  for (const folder of [home, data]) await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  return result;
}

const answers = new Map();
async function checkAll(tools) {
  await eachOf(tools, Number(values['at-once']), async (tool) => {
    const result = await check(tool);
    answers.set(tool.id, result);
    console.log(`${result.works ? 'ok  ' : 'FAIL'} ${result.id} (${result.seconds}s) ${result.says}${result.works || !result.all ? '' : `\n     ${result.all}`}`);
  });
}

await checkAll(chosen);
// A download breaks off now and then, so whatever failed gets one more try.
const failed = chosen.filter(({ id }) => !answers.get(id).works);
if (failed.length) {
  console.log(`\nTrying ${failed.length} again.`);
  await checkAll(failed);
}

// The page has that box because mise starts most tools from conda-forge with a script, which has the whole path in it.
// The box can go once such a tool does without a folder of its own. By now one of the others may have left the window in
// UTF-8, where every script works.
const byScript = ticksTheBox(person) && chosen.find(({ id }) => plan[id].at(-1).startsWith(CONDA_FORGE) && /\.cmd$/i.test(answers.get(id).place));
if (byScript) ordinaryCodePage();
const without = byScript && await check(byScript, false);
if (without) console.log(`\nWithout a folder of its own, ${without.id} ${without.works ? 'works too. The page may not need its box for that any more.' : `does not work: ${[without.says, without.all].filter(Boolean).join('\n     ')}`}`);

const results = [...answers.values()];
const works = results.filter((result) => result.works).length;
const text = [
  `${works} of ${results.length} work on ${COMPUTER}.`,
  ...results.filter((result) => !result.works).map((result) => `${result.id}${result.installed ? ' installs but is of no use' : ' does not install'}: ${result.says}`),
  ...(without ? [`Without a folder of its own ${without.id} ${without.works ? 'works too' : 'does not start'}.`] : []),
].join('\n');
console.log(text);
if (process.env.GITHUB_ACTIONS) {
  const title = `${process.env.TOOLBATCHER_MACHINE ?? COMPUTER}, part ${values.part}${values['beside-apps'] ? ', beside apps' : ''}`;
  console.log(`::${works < results.length ? 'error' : 'notice'} title=${title}::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${text}\n\`\`\`\n`);
}
if (works < results.length) process.exitCode = 1;
