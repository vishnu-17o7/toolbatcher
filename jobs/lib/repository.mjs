// Reads files out of a public git repository without checking it out. Only the list of files is downloaded, and then
// the files that somebody asks for, thousands at a time.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

const AT_ONCE = 6000;
const FETCH = ['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', 'origin', '--quiet', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', '--stdin'];

/** Runs git without anybody's settings, and without letting it ask for a password. */
function start(args, folder) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' };
  const child = spawn('git', args, { cwd: folder, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let said = '';
  child.stderr.setEncoding('utf8').on('data', (text) => (said = (said + text).slice(-2000)));
  const ended = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`git ${args.find((arg) => /^[a-z]/.test(arg) && !arg.includes('='))} failed: ${said.trim() || code}`))));
  });
  // Whoever waits for the output hears of an error there. This keeps it from counting as one that nobody caught.
  ended.catch(() => {});
  child.stdin.on('error', () => {});
  return { child, ended };
}

async function output(args, folder, input = '') {
  const { child, ended } = start(args, folder);
  child.stdin.end(input);
  const pieces = [];
  for await (const piece of child.stdout) pieces.push(piece);
  await ended;
  return Buffer.concat(pieces);
}

/** The answers of "git cat-file --batch": "id blob size", a line break, the file and another line break. */
export function* readBatch(answer) {
  for (let at = 0; at < answer.length;) {
    const end = answer.indexOf(10, at);
    const [id, type, size] = answer.toString('latin1', at, end).split(' ');
    if (type !== 'blob') throw new Error(`git has no file ${id}: ${type}`);
    const start = end + 1;
    yield [id, answer.toString('utf8', start, start + Number(size))];
    at = start + Number(size) + 1;
  }
}

/** The newest state of a repository. A folder that is there already is used as it is. */
export async function openRepository(address, folder) {
  const isNew = !existsSync(folder);
  if (isNew) await output(['clone', '--quiet', '--depth=1', '--filter=blob:none', '--no-checkout', '--single-branch', '--no-tags', address, folder]);
  return {
    /** Calls see(id, path) for every file below a folder. */
    async list(below, see) {
      const { child, ended } = start(['ls-tree', '-r', '--format=%(objectname) %(path)', 'HEAD', '--', below], folder);
      child.stdin.end();
      for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) see(line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1));
      await ended;
    },
    /** The text of each of these files, by id. */
    async read(ids) {
      const texts = new Map();
      const all = [...new Set(ids)];
      for (let at = 0; at < all.length; at += AT_ONCE) {
        const some = all.slice(at, at + AT_ONCE).join('\n') + '\n';
        // git would fetch the missing ones by itself, but one after the other.
        if (isNew) await output(FETCH, folder, some);
        for (const [id, text] of readBatch(await output(['cat-file', '--batch'], folder, some))) texts.set(id, text);
      }
      return texts;
    },
  };
}
