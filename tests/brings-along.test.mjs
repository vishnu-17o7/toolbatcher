import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Brought } from '../jobs/lib/brought.mjs';
import { settle } from '../jobs/lib/computers.mjs';
import { Releases } from '../jobs/lib/conda.mjs';
import { Repairs, filesInTar, repairsIn } from '../jobs/lib/repairs.mjs';
import { Shelf, readNeed } from '../jobs/lib/solve.mjs';
import { entriesInZip } from '../jobs/lib/zip.mjs';
import { readBrought } from '../src/core/list.js';
import { makeTar, makeZip } from './make-archives.mjs';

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

const PATCH = 'From 0123 Mon Sep 17 00:00:00 2001\nSubject: [PATCH] Fix a buffer overflow\n\nThis addresses CVE-2026-85091 and ghsa-PX3W-7g75-hg7w.\n---\n gzwrite.c | 5 ++++-\n\ndiff --git a/x b/x\n+// see CVE-2020-1111\n';

test('repairs that conda-forge put into a build are found in its recipe', () => {
  const made = (recipe, patches) => filesInTar(makeTar({ 'info/index.json': '{}', ...recipe, ...patches }));
  const old = made({ 'info/recipe/meta.yaml': 'source:\n  url: x\n  patches:\n    - patches/overflow.patch\n    - cve-2026-7598.patch\n' }, { 'info/recipe/parent/patches/overflow.patch': PATCH, 'info/recipe/parent/CVE-2026-9999.patch': 'Only used on Windows.' });
  assert.deepEqual([...repairsIn(old)].sort(), ['CVE-2026-7598', 'CVE-2026-85091', 'GHSA-px3w-7g75-hg7w']);
  const several = made({ 'info/recipe/rendered_recipe.yaml': 'recipe:\n  source:\n  - url: x\n  - url: y\n    patches: [0001-CVE-2026-1234-and-CVE-2026-12345.patch]\n' });
  assert.deepEqual([...repairsIn(several)], ['CVE-2026-1234', 'CVE-2026-12345']);
  for (const recipe of ['source:\n  url: x\n', '', 'source:\n', 'a: b\n', '- 1\n']) assert.deepEqual([...repairsIn(made({ 'info/recipe/meta.yaml': recipe }))], [], recipe);
  assert.deepEqual([...repairsIn(made({}))], []);
});

test('the end of a package is enough to read how it was made', () => {
  const zip = makeZip(['x'.repeat(9000), 'the recipe'], ['pkg-a-1-0.tar.zst', 'info-a-1-0.tar.zst']);
  const [program, info] = entriesInZip(zip.subarray(8500), 8500);
  assert.deepEqual([program.name, program.offset, info.name, info.read().toString()], ['pkg-a-1-0.tar.zst', 0, 'info-a-1-0.tar.zst', 'the recipe']);
  assert.throws(() => [...entriesInZip(zip.subarray(-60), zip.length - 60)], /damaged/);
});

test('a repaired build is not called bad, and every build is looked at once', async () => {
  const asked = [];
  const read = async (file) => {
    asked.push(file);
    if (file.endsWith('broken')) throw new Error('gone');
    return filesInTar(makeTar({ 'info/recipe/meta.yaml': 'source: { patches: [CVE-1111-1111.patch] }' }));
  };
  const repairs = new Repairs({ 'linux-64/known': ['CVE-2222-2222'], 'linux-64/unused': [] }, read);
  assert.equal(await repairs.look(['linux-64/known', 'linux-64/new', 'linux-64/broken']), 2);
  assert.deepEqual([asked.filter((file) => file.endsWith('new')).length, asked.includes('linux-64/known'), repairs.failed], [1, false, 1]);
  const problems = ['CVE-1111-1111', 'CVE-2222-2222'];
  assert.deepEqual(['linux-64/known', 'linux-64/new', 'linux-64/broken', undefined].map((file) => repairs.left(problems, file)), [['CVE-1111-1111'], ['CVE-2222-2222'], problems, problems]);
  assert.deepEqual([repairs.left(undefined, 'linux-64/new'), repairs.left([], 'linux-64/new')], [undefined, []]);
  assert.deepEqual(JSON.parse(JSON.stringify(repairs)), { 'linux-64/known': ['CVE-2222-2222'], 'linux-64/new': ['CVE-1111-1111'] });

  const brought = new Brought((name, version, file) => (name === 'zlib' ? repairs.left(problems, file) : []));
  const bad = (file) => readBrought(brought.sum('git', [['git', '1', 5], ['zlib', '1', 5, file]]), brought).bad.map((part) => part.problems.join(' '));
  assert.deepEqual([bad('linux-64/new'), bad('linux-64/known')], [['CVE-2222-2222'], ['CVE-1111-1111']]);
});
