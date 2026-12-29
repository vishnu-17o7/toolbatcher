import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVersions, isTestRelease, keyOf, satisfies } from '../jobs/lib/conda-version.mjs';

// The order printed in conda's documentation of VersionOrder, oldest first. Versions on one line are equal.
const DOCUMENTED = [
  ['0.4', '0.4.0'],
  ['0.4.1.rc', '0.4.1.RC'],
  ['0.4.1'],
  ['0.5a1'],
  ['0.5b3'],
  ['0.5C1'],
  ['0.5'],
  ['0.9.6'],
  ['0.960923'],
  ['1.0'],
  ['1.1dev1'],
  ['1.1_'],
  ['1.1a1'],
  ['1.1.0dev1', '1.1.dev1'],
  ['1.1.a1'],
  ['1.1.0rc1', '1.1.rc1'],
  ['1.1.0', '1.1'],
  ['1.1.0post1', '1.1.post1'],
  ['1.1post1'],
  ['1996.07.12'],
  ['1!0.4.1'],
  ['1!3.1.1.6'],
  ['2!0.4.1'],
];

test('versions sort the way conda documents', () => {
  DOCUMENTED.forEach((older, i) => {
    for (const a of older) {
      for (const b of older) assert.equal(compareVersions(a, b), 0, `${a} = ${b}`);
      for (const b of DOCUMENTED.slice(i + 1).flat()) {
        assert.ok(compareVersions(a, b) < 0, `${a} < ${b}`);
        assert.ok(compareVersions(b, a) > 0, `${b} > ${a}`);
      }
    }
  });
});

test('two versions have the same key exactly when they are the same version', () => {
  const all = DOCUMENTED.flat();
  for (const a of all) for (const b of all) assert.equal(keyOf(a) === keyOf(b), compareVersions(a, b) === 0, `${a} and ${b}`);
  assert.equal(new Set(['1', '1.0', '1.00.0', '0!1'].map(keyOf)).size, 1);
});

test('ordinary versions compare by number, not by letter', () => {
  assert.ok(compareVersions('2.9', '2.10') < 0);
  assert.ok(compareVersions('1.0.2a', '1.0.2k') < 0);
  assert.ok(compareVersions('9e', '9f') < 0);
  assert.ok(compareVersions('20240101', '20250101') < 0);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('3.0-1', '3.0_1'), 0);
});

test('test releases are recognised', () => {
  for (const version of ['3.15.0rc1', '2.0b3', '1.0.dev4', '4.0.0-beta.2', '1.2.3alpha', '0.5a1']) {
    assert.ok(isTestRelease(version), version);
  }
  for (const version of ['2.56.1', '1.0.2k', '9e', '2.9.0.post0', '7.1.2_1', '1.1.1w', '2024a', '2025b']) {
    assert.ok(!isTestRelease(version), version);
  }
});

test('requirements are read the way conda reads them', () => {
  const fits = [
    ['2.20.3', '>=2.20.1,<2.21.0a0'], ['3.12.4', '3.12.*'], ['3.12.4', '3.12.*|3.13.*'], ['3.13.1', '3.12.*|3.13.*'],
    ['1.2.3', '1.2.3'], ['1.2.3', '==1.2.3'], ['1.2.9', '=1.2'], ['1.2', '*'], ['1.4.7', '~=1.4.2'], ['2.0', '!=1.9'],
    ['1.1.1w', '>=1.1.1a,<1.1.2a'], ['3.10', '>=3.9.*'],
  ];
  const misses = [
    ['2.21.0', '>=2.20.1,<2.21.0a0'], ['3.1.4', '3.12.*'], ['3.120', '3.12.*'], ['1.2.4', '1.2.3'], ['1.20', '=1.2'],
    ['1.5.0', '~=1.4.2'], ['1.9', '!=1.9'], ['3.8', '>=3.9'],
  ];
  for (const [version, requirement] of fits) assert.ok(satisfies(version, requirement), `${version} fits ${requirement}`);
  for (const [version, requirement] of misses) assert.ok(!satisfies(version, requirement), `${version} misses ${requirement}`);
});
