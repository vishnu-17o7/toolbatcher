// Asks mise what comes along with every well-known tool, and compares that with what the package list says.
//
//   node jobs/check-along.mjs [--computer linux-x64] [--at-once 4]      after npm run packages
//
// The list answers that for 35,000 packages and five kinds of computer, so it can't ask mise each time. It works
// the answers out itself, in jobs/lib/solve.mjs. This tells when mise has begun to answer differently.

import { appendFile, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { WAIT_DAYS } from '../src/core/commands.js';
import { COMPUTERS, DAY, readBrought, readPopular } from '../src/core/list.js';
import { CONDA_FORGE } from '../src/core/names.js';
import { eachOf, openMise } from './lib/mise.mjs';

/** One answer in fifty may differ: two packages can be equally good, and then either is right. */
const MOST_DIFFERENT = 0.02;

const { values } = parseArgs({ options: { 'computer': { type: 'string' }, 'at-once': { type: 'string', default: '4' } } });
const list = JSON.parse(await readFile(new URL('../public/data/popular.json', import.meta.url), 'utf8'));
const oldEnough = list.made * 1000 - WAIT_DAYS * DAY;

const questions = Object.entries(list.tools).filter(([id]) => id.startsWith(CONDA_FORGE)).flatMap(([id, row]) => {
  const { on } = readPopular(row);
  return COMPUTERS.filter((computer) => (!values.computer || values.computer === computer) && on[computer]?.version && !on[computer].id)
    .map((computer) => ({ id, computer, version: on[computer].version, along: readBrought(on[computer].along, list) }));
});

/** What the list has wrong about one tool, or nothing. */
function compare({ id, along }, real) {
  real.delete(id.slice(CONDA_FORGE.length));
  if (!along) return `the list gives no answer, mise takes ${real.size}`;
  if (along.count !== real.size) return `${along.count} others in the list, ${real.size} from mise`;
  const wrong = along.bad.filter(({ name, version }) => real.get(name) !== version);
  return wrong.length ? wrong.map(({ name, version }) => `${name} ${version} in the list, ${real.get(name) ?? 'nothing'} from mise`).join(', ') : undefined;
}

const mise = await openMise();
const differences = [];
try {
  await eachOf(questions, Number(values['at-once']), async (question) => {
    const { id, version, computer } = question;
    const difference = await mise.lock(id, version, computer, oldEnough).then((real) => compare(question, real), (error) => `mise has no answer: ${String(error.stderr || error.message).trim().split('\n')[0]}`);
    if (difference) differences.push(`${id} ${version} on ${computer}: ${difference}`);
  });
} finally {
  await mise.close();
}

const text = [`${questions.length - differences.length} of ${questions.length} answers about what comes along are the same as mise’s.`, ...differences.sort()].join('\n');
console.log(text);
const isWrong = !questions.length || differences.length > questions.length * MOST_DIFFERENT;
if (process.env.GITHUB_ACTIONS) {
  console.log(`::${isWrong ? 'error' : 'notice'} title=What comes along::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### What comes along\n\n\`\`\`\n${text}\n\`\`\`\n`);
}
if (isWrong) process.exitCode = 1;
