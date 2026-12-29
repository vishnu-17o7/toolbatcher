// Asks mise, the installer, which tools it knows by a short name and which versions of them exist.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MISE_DOCS, SOURCES } from '../../src/core/commands.js';
import { MACOS } from './solve.mjs';

const run = promisify(execFile);
// npm has a build for every system except Windows, where mise has to be installed first.
const PINNED = fileURLToPath(new URL(`../../node_modules/@jdxcode/mise-${process.platform}-${process.arch}/bin/mise`, import.meta.url));

/** Runs mise with a home folder of its own, so nobody's settings change the answers. */
export async function openMise() {
  const program = process.env.TOOLBATCHER_MISE ?? (existsSync(PINNED) ? PINNED : 'mise');
  const home = await mkdtemp(path.join(tmpdir(), 'toolbatcher-'));
  const env = { ...process.env, MISE_HIDE_UPDATE_WARNING: '1', MISE_LOG_LEVEL: 'error' };
  for (const kind of ['DATA', 'CACHE', 'STATE', 'CONFIG']) env[`MISE_${kind}_DIR`] = path.join(home, kind.toLowerCase());

  async function ask(args, more = {}) {
    try {
      const { stdout } = await run(program, args, { cwd: home, timeout: 60_000, maxBuffer: 64 * 1024 * 1024, ...more, env: { ...env, ...more.env } });
      return stdout;
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error(`mise is missing on this computer. How to get it: ${MISE_DOCS}`, { cause: error });
      throw error;
    }
  }

  return {
    version: async () => (await ask(['--version'])).trim().split(' ')[0],
    registry: async () => JSON.parse(await ask(['registry', '--json'])),
    /** Every version with the moment it came out, where that is known. */
    versions: async (tool) => JSON.parse(await ask(['ls-remote', '--json', tool])).map(({ version, created_at: createdAt }) => ({
      version,
      released: Date.parse(createdAt) || undefined,
    })),
    /**
     * Which packages mise would put on a kind of computer for one version of a conda-forge package, as names with
     * their versions. It installs nothing: it only writes down what it would install, in a lock file.
     */
    async lock(id, version, computer, oldEnough) {
      const folder = await mkdtemp(path.join(home, 'lock-'));
      await writeFile(path.join(folder, 'mise.toml'), `[tools]\n${JSON.stringify(id)} = ${JSON.stringify(version)}\n`);
      const settings = { MISE_YES: '1', MISE_TRUSTED_CONFIG_PATHS: folder, MISE_ENABLE_BACKENDS: SOURCES.join(','), MISE_MINIMUM_RELEASE_AGE: new Date(oldEnough).toISOString(), CONDA_OVERRIDE_OSX: MACOS };
      await ask(['lock', '--platform', computer], { cwd: folder, env: settings });
      const written = await readFile(path.join(folder, 'mise.lock'), 'utf8');
      // A file is called name-version-build, and only the name can have a dash in it.
      return new Map([...written.matchAll(/^\[conda-packages\.[\w-]+\."([^"@]+)-([^"@-]+)-[^"@-]+@/gm)].map(([, name, its]) => [name, its]));
    },
    /** Runs a program from one of conda-forge's packages, without installing it for anybody. */
    start: (id, name, args, more) => ask(['exec', id, '--', name, ...args], more),
    close: () => rm(home, { recursive: true, force: true }),
  };
}

/** Where mise would get a tool from with the settings that the page gives, or nothing when they rule it out. */
export const allowedSource = (tool) => tool.backends.find((backend) => SOURCES.includes(backend.split(':')[0]));

/** Does something for every item, a few at a time. */
export async function eachOf(items, atOnce, work) {
  const waiting = [...items];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (waiting.length) await work(waiting.shift());
  }));
}
