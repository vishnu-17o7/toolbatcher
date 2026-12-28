// Asks mise, the installer, which tools it knows by a short name and which versions of them exist.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const PINNED = fileURLToPath(new URL('../node_modules/@jdxcode/mise-linux-x64/bin/mise', import.meta.url));

/** Runs mise with a home folder of its own, so nobody's settings change the answers. */
export async function openMise() {
  const program = process.env.TOOLBATCHER_MISE ?? (existsSync(PINNED) ? PINNED : 'mise');
  const home = await mkdtemp(path.join(tmpdir(), 'toolbatcher-'));
  const env = { ...process.env, MISE_HIDE_UPDATE_WARNING: '1', MISE_LOG_LEVEL: 'error' };
  for (const kind of ['DATA', 'CACHE', 'STATE', 'CONFIG']) env[`MISE_${kind}_DIR`] = path.join(home, kind.toLowerCase());

  async function ask(...args) {
    const { stdout } = await run(program, args, { env, cwd: home, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  }

  return {
    version: async () => (await ask('--version')).trim().split(' ')[0],
    registry: async () => JSON.parse(await ask('registry', '--json')),
    /** Every version with the moment it came out, where that is known. */
    versions: async (tool) => JSON.parse(await ask('ls-remote', '--json', tool)).map(({ version, created_at: createdAt }) => ({
      version,
      released: Date.parse(createdAt) || undefined,
    })),
    close: () => rm(home, { recursive: true, force: true }),
  };
}

/** The sources that the page's safety rule lets mise use. Everything else runs scripts from a public registry. */
export const ALLOWED_SOURCES = ['core', 'aqua', 'conda'];

export const allowedSource = (tool) =>
  tool.backends.find((backend) => ALLOWED_SOURCES.includes(backend.split(':')[0]));

/** Does something for every item, a few at a time. */
export async function eachOf(items, atOnce, work) {
  const waiting = [...items];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (waiting.length) await work(waiting.shift());
  }));
}
