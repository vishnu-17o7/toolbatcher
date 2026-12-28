// Installs popular tools one by one, each with a clean mise of its own, and runs them.
//
//   node jobs/check-tools.mjs [--part 1/4] [--at-once 4] [--only conda]
//   node jobs/check-tools.mjs --plan      prints which tools the package list offers on which system
//
// A tool passes when the command written down for it in data/tools.json is there and starts. Being installed
// is not enough: some packages install fine and add no command at all. TOOLBATCHER_PLAN holds the plan, so
// that a tool is only tried where people can choose it.

import { execFile } from 'node:child_process';
import { appendFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { SOURCES, WAIT_DAYS } from '../src/core/commands.js';
import { readPopular } from '../src/core/list.js';
import { eachOf } from './lib/mise.mjs';

const run = promisify(execFile);
const SYSTEM = { linux: 'linux', darwin: 'macos', win32: 'windows' }[process.platform];
const VERSION_QUESTIONS = [['--version'], ['version'], ['-version'], ['-V'], ['-v'], ['-ver'], ['--help']];

const { values } = parseArgs({
  options: {
    'part': { type: 'string', default: '1/1' },
    'at-once': { type: 'string', default: '3' },
    'only': { type: 'string' },
    'plan': { type: 'boolean', default: false },
  },
});

const read = async (file) => JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));

if (values.plan) {
  const { tools } = await read('public/data/popular.json');
  console.log(JSON.stringify(Object.fromEntries(Object.entries(tools).map(([id, row]) => [id, readPopular(row).systems]))));
  process.exit();
}

const mise = process.env.TOOLBATCHER_MISE ?? 'mise';
const plan = JSON.parse(process.env.TOOLBATCHER_PLAN || '{}');
const [part, parts] = values.part.split('/').map(Number);
const chosen = (await read('data/tools.json')).tools
  .filter((tool) => !tool.id.startsWith('manual:') && (plan[tool.id] ?? [SYSTEM]).includes(SYSTEM))
  .filter((tool) => !values.only || tool.id.startsWith(`${values.only}:`))
  .filter((_, index) => index % parts === part - 1);

// eslint-disable-next-line no-control-regex
const linesOf = (text) => String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
const firstLine = (text) => linesOf(text)[0] ?? '';

/** The line that says what went wrong. A warning about a download that was tried again does not. */
function reason(error) {
  const lines = linesOf(error.stderr || error.stdout || error.message).filter((line) => !line.includes('WARN'));
  return lines.find((line) => /ERROR|✗/.test(line)) ?? lines.find((line) => /error|fail|cannot/i.test(line)) ?? firstLine(error.message);
}

/** A path without links and without the short names of Windows, so that two ways to write one place are equal. */
const real = (file) => realpath(file).catch(() => '');

async function starts(env, home, command) {
  let last = '';
  // Ask mise for the place first: the computer may have a program of this name already.
  const place = await run(mise, ['which', command], { env, cwd: home, timeout: 60_000 }).then(({ stdout }) => real(stdout.trim()), () => '');
  if (!place.startsWith(await real(home))) return { ok: false, says: `there is no command called ${command}` };
  for (const question of VERSION_QUESTIONS) {
    try {
      const { stdout, stderr } = await run(mise, ['exec', '--', command, ...question], { env, cwd: home, timeout: 60_000 });
      return { ok: true, says: firstLine(stdout) || firstLine(stderr) };
    } catch (error) {
      last ||= reason(error);
    }
  }
  return { ok: false, says: last };
}

async function check(tool) {
  const home = await mkdtemp(path.join(tmpdir(), 'tool-'));
  // The key for GitHub only raises the number of questions mise may ask there. The tools never see it.
  const { MISE_GITHUB_TOKEN: key, ...usual } = process.env;
  const env = { ...usual, MISE_MINIMUM_RELEASE_AGE: `${WAIT_DAYS}d`, MISE_ENABLE_BACKENDS: SOURCES.join(','), MISE_YES: '1' };
  for (const kind of ['DATA', 'CACHE', 'STATE', 'CONFIG']) env[`MISE_${kind}_DIR`] = path.join(home, kind.toLowerCase());
  // Rust and .NET go into folders that mise shares with the rest of the computer, unless it is told otherwise.
  for (const kind of ['CARGO_HOME', 'RUSTUP_HOME', 'DOTNET_ROOT']) env[`MISE_${kind}`] = path.join(home, kind.toLowerCase());
  const began = Date.now();
  const result = { id: tool.id, system: SYSTEM, installed: false, works: false, says: '' };
  try {
    await run(mise, ['use', '-g', tool.id], { env: key ? { ...env, MISE_GITHUB_TOKEN: key } : env, cwd: home, timeout: 10 * 60_000, maxBuffer: 32 * 1024 * 1024 });
    result.installed = true;
    const answer = await starts(env, home, tool.command);
    Object.assign(result, { works: answer.ok, says: answer.says });
  } catch (error) {
    result.says = reason(error);
  }
  result.says = result.says.slice(0, 200);
  result.seconds = Math.round((Date.now() - began) / 1000);
  await rm(home, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  return result;
}

const answers = new Map();
async function checkAll(tools) {
  await eachOf(tools, Number(values['at-once']), async (tool) => {
    const result = await check(tool);
    answers.set(tool.id, result);
    console.log(`${result.works ? 'ok  ' : 'FAIL'} ${result.id} (${result.seconds}s) ${result.says}`);
  });
}

await checkAll(chosen);
// A download breaks off now and then, so whatever failed gets one more try.
const failed = chosen.filter(({ id }) => !answers.get(id).works);
if (failed.length) {
  console.log(`\nTrying ${failed.length} again.`);
  await checkAll(failed);
}

const results = [...answers.values()];
const works = results.filter((result) => result.works).length;
const text = [
  `${works} of ${results.length} work on ${SYSTEM}.`,
  ...results.filter((result) => !result.works).map((result) => `${result.id}${result.installed ? ' installs but does not start' : ' does not install'}: ${result.says}`),
].join('\n');
console.log(text);
if (process.env.GITHUB_ACTIONS) {
  const title = `${SYSTEM}, part ${values.part}`;
  console.log(`::${works < results.length ? 'error' : 'notice'} title=${title}::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${text}\n\`\`\`\n`);
}
if (works < results.length) process.exitCode = 1;
