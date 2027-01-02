// Lets a real conda client solve the environment.yml of every kit, for each kind of computer. It installs nothing.
//
//   node jobs/check-conda.mjs      after npm run packages
//
// One name or version that conda-forge does not have for a computer makes conda refuse the whole file.

import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { byId, popularTools } from '../src/core/catalog.js';
import { environmentFile } from '../src/core/commands.js';
import { COMPUTERS } from '../src/core/list.js';
import { CONDA_FORGE } from '../src/core/names.js';
import { entryFor, readyItems, resolve } from '../src/core/setup.js';
import { FILES } from './lib/conda.mjs';
import { openMise } from './lib/mise.mjs';
import { MACOS } from './lib/solve.mjs';

const LONGEST = 5 * 60_000;
const read = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), 'utf8'));

const [written, kits, list] = await Promise.all(['data/tools.json', 'data/kits.json', 'public/data/popular.json'].map(read));
const tools = popularTools(written, list);
const known = byId(tools);
// What mise has under another name than conda-forge, all together.
const others = { name: 'All that conda-forge has another name for', tools: tools.filter(({ id, twin }) => twin && !id.startsWith(CONDA_FORGE)).map(({ id }) => id) };

const folder = await mkdtemp(path.join(tmpdir(), 'toolbatcher-conda-'));
const mise = await openMise();
const env = { MAMBA_ROOT_PREFIX: folder, CONDA_OVERRIDE_OSX: MACOS, CONDA_OVERRIDE_LINUX: '6.8', CONDA_OVERRIDE_GLIBC: '2.39' };
const wrong = [];
let works = 0;
try {
  for (const computer of COMPUTERS) {
    for (const kit of [...kits, others]) {
      const setup = { tools: kit.tools.map((id) => entryFor(known.get(id))) };
      const file = path.join(folder, 'environment.yml');
      await writeFile(file, environmentFile(readyItems(resolve(setup, known, computer, { complete: true })), kit.name, computer));
      const args = ['create', '--dry-run', '--yes', '--json', '--name', 'try', '--file', file, '--platform', FILES[computer]];
      const problem = await mise.start('conda:micromamba', 'micromamba', args, { env, timeout: LONGEST }).then(() => undefined, (error) => String(error.stderr || error.message).trim());
      if (problem === undefined) works++;
      else wrong.push(`${kit.name} on ${computer}: ${problem}`);
    }
  }
} finally {
  await mise.close();
  await rm(folder, { recursive: true, force: true });
}

const text = [`conda can solve ${works} of ${works + wrong.length} files.`, ...wrong].join('\n');
console.log(text);
if (process.env.GITHUB_ACTIONS) {
  console.log(`::${wrong.length ? 'error' : 'notice'} title=Without mise::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Without mise\n\n\`\`\`\n${text}\n\`\`\`\n`);
}
if (wrong.length || !works) process.exitCode = 1;
