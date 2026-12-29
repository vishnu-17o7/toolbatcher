import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Brought } from '../jobs/lib/brought.mjs';
import { settle } from '../jobs/lib/computers.mjs';
import { Releases } from '../jobs/lib/conda.mjs';
import { Shelf, readNeed } from '../jobs/lib/solve.mjs';
import { readBrought } from '../src/core/list.js';

test('what a package needs is split into name, version and build', () => {
  for (const [text, name, version, build] of [
    ['numpy', 'numpy', '*', '*'], ['python >=3.10,<3.15.0a0', 'python', '>=3.10,<3.15.0a0', '*'], ['python_abi 3.14.* *_cp314', 'python_abi', '3.14.*', '*_cp314'],
    ['libgcc-ng ==16.2.0=*_10', 'libgcc-ng', '==16.2.0', '*_10'], ['blas * openblas', 'blas', '*', 'openblas'], ['lib >= 1.2, < 2', 'lib', '>=1.2,<2', '*'], ['ruby =3.4', 'ruby', '=3.4', '*'], ['ruby =3.4.1 h1_0', 'ruby', '3.4.1', 'h1_0'],
    ['__archspec * x86_64_v3', '__archspec', '*', 'x86_64_v3'], ['mpi[build="^(mpich|openmpi)$"]', 'mpi', '*', '^(mpich|openmpi)$'],
  ]) assert.deepEqual({ ...readNeed(text) }, { name, version, build, number: undefined }, text);
});

/** A shelf from lines such as "app 1.0: helper >=2, zlib | never 3". Behind the "|" is what it does not go together with. */
function shelfOf(lines, computer = 'linux-x64') {
  const shelf = new Shelf(computer);
  const list = (text) => (text ?? '').split(',').map((one) => one.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const [, name, version, build = '0', needs, limits] = /^(\S+) ([^\s:]+)(?: ([^\s:|]+))?(?:: ([^|]*?))? ?(?:\| (.*))?$/.exec(line);
    shelf.add(shelf.read({ name, version, build, build_number: Number(/\d+$/.exec(build)?.[0] ?? 0), depends: list(needs), constrains: list(limits), size: 1000 }, i));
  });
  return shelf;
}
const names = (all) => all?.map(({ name, version }) => `${name} ${version}`).sort().join(', ');

test('the newest of everything comes along, and nothing that is not needed', () => {
  const shelf = shelfOf(['app 1.0: helper', 'app 2.0: helper >=1.5', 'helper 1.0', 'helper 1.5: deep', 'helper 1.10: deep', 'deep 1', 'other 1']);
  assert.equal(names(shelf.solve('app', '2.0')), 'app 2.0, deep 1, helper 1.10');
  assert.equal(names(shelf.solve('app', '1.0')), 'app 1.0, deep 1, helper 1.10');
  assert.equal(names(shelf.solve('app')), 'app 2.0, deep 1, helper 1.10');
});

test('packages that disagree are thought through again', () => {
  // The newest "one" and the newest "two" want different versions of "base", and only an older "two" fits.
  const shelf = shelfOf(['app 1: one, two', 'one 3: base >=2', 'two 5: base <2', 'two 4: base >=1', 'base 1', 'base 2.5']);
  assert.equal(names(shelf.solve('app')), 'app 1, base 2.5, one 3, two 4');
});

test('no answer is not the same as impossible', () => {
  const shelf = shelfOf(['app 1: one, two', 'one 3: base >=2', 'two 5: base <2', 'base 1', 'base 2', 'lost 1: gone', 'gpu 1: __cuda', 'mac 1: __osx']);
  for (const name of ['app', 'lost', 'gpu', 'mac', 'never-heard-of-it']) assert.deepEqual(shelf.solve(name), [], name);
});

test('a package can refuse others without needing them', () => {
  const shelf = shelfOf(['app 1: one, two', 'one 1 | two <2', 'two 1', 'two 2']);
  assert.equal(names(shelf.solve('one')), 'one 1');
  assert.equal(names(shelf.solve('app')), 'app 1, one 1, two 1');
});

test('builds are chosen for this computer, and special ones only when asked for', () => {
  const lines = ['level 3 3: __archspec * x86_64_v3', 'level 4 4: __archspec * x86_64_v4', 'level 1 1: __archspec * aarch64', 'fast 1 a_0: level >=4', 'fast 1 b_0: level >=3', 'fast 1 c_0: level ==1', 'new 1: __osx >=26'];
  const build = (computer) => shelfOf(lines, computer).solve('fast')?.find(({ name }) => name === 'fast')?.build;
  assert.deepEqual([build('linux-x64'), build('linux-arm64'), build('macos-arm64')], ['b_0', 'c_0', undefined]);
  assert.deepEqual(shelfOf(lines, 'macos-arm64').solve('new'), []);
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 29);

test('a Mac gets what runs on macOS 15, which is more than mise takes for granted elsewhere', () => {
  const lines = ['old 1: __osx >=11.0', 'database 1: __osx >=13.3', 'model 1: __osx >=15.0', 'next 1: __osx >=26.0'];
  for (const computer of ['macos-arm64', 'macos-x64']) {
    const shelf = shelfOf(lines, computer);
    assert.deepEqual(['old', 'database', 'model', 'next'].map((name) => names(shelf.solve(name))), ['old 1', 'database 1', 'model 1', ''], computer);
  }
});

test('each kind of computer gets its own answers, with every part stored once', () => {
  const releases = new Releases('windows-x64', NOW - 3 * DAY);
  for (const [name, version, days, depends = []] of [
    ['node', '22.1.0', 90, ['base']], ['node', '22.2.0', 60, ['base']], ['node', '24.0.0', 30, ['base >=2']], ['node', '24.1.0', 1, ['base']],
    ['base', '1', 90], ['base', '2', 80], ['late', '1', 1], ['only-unix', '1', 90, ['__unix']], ['lost', '1', 90, ['never-heard-of-it']],
  ]) releases.add({ name, version, build: '0', build_number: 0, timestamp: NOW - days * DAY, depends, size: 5 });
  const { packages, parts, brought, open } = settle(releases, { node: 'major' });
  const listOf = (along) => [...brought[along]].map((number) => parts[number].slice(0, 3).join(' ')).sort();

  assert.deepEqual([...packages.keys()].sort(), ['base', 'node']);
  assert.equal(packages.get('node').ready, '24.0.0');
  assert.deepEqual(listOf(packages.get('node').along), ['base 2 5', 'node 24.0.0 5']);
  assert.deepEqual(packages.get('node').lines.map(({ line, version, along }) => [line, version, listOf(along)]), [['24', '24.0.0', ['base 2 5', 'node 24.0.0 5']], ['22', '22.2.0', ['base 2 5', 'node 22.2.0 5']]]);
  assert.equal(new Set(parts.map(String)).size, parts.length);
  assert.deepEqual(parts.find(([name]) => name === 'node'), ['node', '24.0.0', 5, 'win-64/node-24.0.0-0']);
  assert.equal(open, 0);
});

test('what comes along is counted, and the bad ones are named once', () => {
  const problems = { 'perl 5': ['CVE-1', 'CVE-2'], 'zlib 1': ['CVE-3'], 'fine 1': [] };
  const brought = new Brought((name, version) => problems[`${name} ${version}`]);
  const git = brought.sum('git', [['git', '2', 20e6], ['perl', '5', 15e6], ['zlib', '1', 60_000], ['fine', '1', 1e6], ['odd', '1', 1e6]]);
  const curl = brought.sum('curl', [['curl', '8', 400_000], ['zlib', '1', 60_000]]);
  const jq = brought.sum('jq', [['jq', '1.8', 300_000]]);
  assert.deepEqual([git, curl, jq], [[4, 37, 1, 1], [1, 0.5, 0, 2], [0, 0.3]]);
  assert.deepEqual(brought.sum('git-2', [['git-2', '2', 1], ['zlib', '1', 1], ['perl', '5', 1]])[3], 1);
  assert.deepEqual(readBrought(git, brought), { count: 4, size: 37, unchecked: 1, bad: [{ name: 'perl', version: '5', problems: ['CVE-1', 'CVE-2'] }, { name: 'zlib', version: '1', problems: ['CVE-3'] }] });
  assert.deepEqual(readBrought(jq, brought), { count: 0, size: 0.3, unchecked: 0, bad: [] });
  assert.deepEqual(readBrought(brought.sum('empty', [['empty', '1', 0]]), brought), { count: 0, size: 0, unchecked: 0, bad: [] });
  assert.equal(readBrought(undefined, brought), undefined);
});

test('two builds of the same version can be different', () => {
  // conda-forge repairs some problems itself, and only builds from then on have the repair in them.
  const brought = new Brought((name, version, file) => (file === 'zlib-1-repaired' ? [] : ['CVE-1']));
  const bad = (file) => readBrought(brought.sum('git', [['git', '1', 5], ['zlib', '1', 5, file]]), brought).bad.map((part) => part.problems.join(' '));
  assert.deepEqual([bad('zlib-1-repaired'), bad('zlib-1-older')], [[], ['CVE-1']]);
});
