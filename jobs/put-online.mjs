// Makes the finished page the public one at Vercel.
//
//   node jobs/put-online.mjs --ask     only find out whether Vercel lets this run in
//   node jobs/put-online.mjs dist      put the files in dist online
//
// There is no password for this anywhere. GitHub vouches for its own run, and Vercel lets that run in if the owner of
// the project has allowed this repository to deploy it. README.md says how.

import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { Refused, deploy, hasArrived, readPage, signIn } from './lib/vercel.mjs';

const { positionals: [folder], values: options } = parseArgs({ allowPositionals: true, options: { ask: { type: 'boolean', default: false } } });
const { VERCEL_TEAM: team, VERCEL_PROJECT: project, ADDRESS: address, GITHUB_OUTPUT: output } = process.env;

if (options.ask) {
  try {
    await signIn({ team });
    await appendFile(output, 'allowed=true\n');
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.log(`::notice::The page stays as it is, because Vercel does not let this repository in yet. README.md says how to allow it. ${error.message}`);
  }
} else {
  const settings = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const files = await readPage(folder, settings);
  await deploy(await signIn({ team }), { project, name: 'toolbatcher', files });
  const list = 'data/popular.json';
  if (!await hasArrived(`${address}/${list}`, await readFile(path.join(folder, list), 'utf8'))) throw new Error(`Vercel took the page, but ${address} does not have the new list.`);
  console.log(`${files.size - 1} files are online at ${address}`);
}
