import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';

import { describePackage, describeRegistry, kindOf, originOf, recommendedLine, soundAlike, systemsFromMise, versionLines } from '../jobs/lib/assemble.mjs';
import { checkList } from '../jobs/lib/check-list.mjs';
import { Releases, commonVersion } from '../jobs/lib/conda.mjs';
import { eachRecord } from '../jobs/lib/records.mjs';
import { Vulnerabilities, pypiNameIn, repositoryIn, versionInTag } from '../jobs/lib/vulnerabilities.mjs';
import { filesInZip } from '../jobs/lib/zip.mjs';
import { DAY, packPopular, packRow, readPopular, readRow } from '../src/core/list.js';

const NOW = Date.UTC(2026, 11, 28);
const OLD_ENOUGH = NOW - 3 * DAY;
const daysAgo = (days) => NOW - days * DAY;
const EVERY = ['linux', 'macos', 'windows'];

/** A zip file made by hand: every second entry is packed, the others are stored as they are. */
function makeZip(files) {
  const parts = [];
  const directory = [];
  let at = 0;
  files.forEach((text, i) => {
    const name = Buffer.from(`${i}.json`);
    const data = Buffer.from(text);
    const packed = i % 2 ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i % 2 ? 8 : 0, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, name, packed);
    directory.push(entry, name);
    at += 30 + name.length + packed.length;
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

test('package files are read in pieces of any size', async () => {
  const records = { 'a-1.conda': { name: 'a', version: '1', depends: ['b {>=2}', 'quote " and \\ and }'] }, 'é-2.conda': { name: 'é', version: '2', nested: { deep: { er: 1 } } }, 'c.conda': {} };
  const bytes = Buffer.from(JSON.stringify({ 'info': { subdir: 'noarch' }, 'packages': {}, 'packages.conda': records, 'removed': [], 'repodata_version': 1 }));
  for (const size of [1, 2, 3, 7, 64, bytes.length]) {
    const chunks = Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
    const seen = [];
    assert.equal(await eachRecord(Readable.from(chunks), (record) => seen.push(record)), 3);
    assert.deepEqual(seen, Object.values(records), `pieces of ${size}`);
  }
  await assert.rejects(eachRecord(Readable.from([bytes.subarray(0, 90)]), () => {}), /ended in the middle/);
});

test('zip files are read, damaged ones are refused', () => {
  const zip = makeZip(['{"a":1}', 'x'.repeat(5000), '']);
  assert.deepEqual([...filesInZip(zip)].map((file) => file.toString().length), [7, 5000, 0]);
  assert.throws(() => [...filesInZip(zip.subarray(0, zip.length - 30))], /not a complete zip/);
  assert.throws(() => [...filesInZip(Buffer.concat([zip.subarray(0, 10), zip.subarray(14)]))], /damaged/);
});

test('the origin of a package is read from its addresses', () => {
  assert.equal(repositoryIn('https://github.com/BurntSushi/ripgrep/archive/14.1.0.tar.gz'), 'burntsushi/ripgrep');
  assert.equal(repositoryIn('git@github.com:jqlang/jq.git'), 'jqlang/jq');
  assert.equal(repositoryIn('https://example.com/a/b'), undefined);
  assert.equal(pypiNameIn('https://pypi.org/packages/source/H/HTTPie/httpie-3.2.4.tar.gz'), 'httpie');
  assert.deepEqual(originOf({ source_url: ['https://pypi.io/packages/source/r/ruamel.yaml/x.tar.gz'], dev_url: 'https://github.com/conda-forge/x', home: 'https://github.com/A/B' }), { pypi: 'ruamel-yaml', repository: 'a/b' });
  assert.deepEqual(originOf(undefined), { pypi: undefined, repository: undefined });
});

test('tags are read as versions only when they name one', () => {
  for (const [tag, repository, version] of [['v2.45.1', 'git/git', '2.45.1'], ['jq-1.7', 'jqlang/jq', '1.7'], ['curl-8_5_0', 'curl/curl', '8.5.0'], ['release-1.2', 'a/b', '1.2'], ['chart-2.0', 'helm/helm', undefined], ['nightly', 'a/b', undefined]]) {
    assert.equal(versionInTag(tag, repository), version, tag);
  }
});

const vulnerabilities = new Vulnerabilities();
vulnerabilities.addPypi(makeZip([
  JSON.stringify({ id: 'GHSA-1', aliases: ['CVE-2023-48052'], affected: [{ package: { ecosystem: 'PyPI', name: 'HTTPie' }, versions: ['3.2.4'], ranges: [] }] }),
  JSON.stringify({ id: 'PYSEC-2', affected: [{ package: { ecosystem: 'PyPI', name: 'httpie' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '1.0' }, { fixed: '2.0' }, { introduced: '3.0' }, { last_affected: '3.1' }] }] }] }),
  JSON.stringify({ id: 'GHSA-3', withdrawn: '2024-01-01', affected: [{ package: { ecosystem: 'PyPI', name: 'httpie' }, versions: ['3.2.4'] }] }),
]));
vulnerabilities.addRepositories(makeZip([
  JSON.stringify({ id: 'CVE-2024-1', affected: [{ ranges: [{ type: 'GIT', repo: 'https://github.com/jqlang/jq' }], versions: ['jq-1.7', 'jq-1.6'] }] }),
  JSON.stringify({ id: 'CVE-2024-2', affected: [{ ranges: [{ type: 'GIT', repo: 'https://github.com/not/wanted' }], versions: ['v1'] }] }),
  JSON.stringify({ id: '<img src=x>', affected: [{ ranges: [{ type: 'GIT', repo: 'https://github.com/jqlang/jq' }], versions: ['jq-1.7'] }] }),
]), new Set(['jqlang/jq']));

test('no data is not the same as no known problems', () => {
  assert.deepEqual(vulnerabilities.in('3.2.4', { pypi: 'httpie' }), ['CVE-2023-48052']);
  assert.deepEqual(vulnerabilities.in('1.5', { pypi: 'httpie' }), ['PYSEC-2']);
  assert.deepEqual(vulnerabilities.in('3.1', { pypi: 'httpie' }), ['PYSEC-2']);
  for (const version of ['0.9', '2.0', '2.5', '3.2']) assert.deepEqual(vulnerabilities.in(version, { pypi: 'httpie' }), [], version);
  assert.deepEqual(vulnerabilities.in('1.0', { pypi: 'never-reported' }), []);
  assert.deepEqual(vulnerabilities.in('1.7', { repository: 'jqlang/jq' }), ['CVE-2024-1']);
  assert.deepEqual(vulnerabilities.in('1.8', { repository: 'jqlang/jq' }), []);
  assert.equal(vulnerabilities.in('1', { repository: 'not/wanted' }), undefined);
  assert.equal(vulnerabilities.in('1', {}), undefined);
});

function releases(records) {
  const all = new Releases(OLD_ENOUGH);
  for (const [name, version, days, systems, depends = []] of records) all.add({ name, version, timestamp: daysAgo(days), depends }, systems);
  all.dropImpossible();
  return all.packages;
}
const ready = (entry) => Object.fromEntries(Object.entries(entry.systems).map(([name, system]) => [name, system.ready]));

test('a new release waits three days, and test releases are never chosen', () => {
  const packages = releases([['git', '2.55', 60, EVERY], ['git', '2.56', 10, EVERY], ['git', '2.57', 1, EVERY], ['git', '3.0.0rc1', 20, EVERY], ['new', '1.0', 1, EVERY]]);
  assert.deepEqual(ready(packages.get('git')), { linux: '2.56', macos: '2.56', windows: '2.56' });
  assert.equal(describePackage('new', packages.get('new'), {}, vulnerabilities, OLD_ENOUGH), undefined);
});

test('a system is left out when the newest version does not run there', () => {
  // Ansible once said it ran everywhere and later said it does not run on Windows. mise takes the newest one.
  const packages = releases([['ansible', '9.0', 400, EVERY], ['ansible', '15.0', 30, EVERY, ['__unix']]]);
  assert.deepEqual(ready(packages.get('ansible')), { linux: '15.0', macos: '15.0' });
});

test('a system is left out when something the package needs is missing there', () => {
  const packages = releases([
    ['app', '1.0', 30, EVERY, ['helper >=2', 'python >=3.10']], ['helper', '1.5', 30, ['windows']], ['helper', '2.1', 30, ['linux', 'macos'], ['deep']],
    ['deep', '1', 30, ['linux']], ['python', '3.12.1', 30, EVERY], ['gpu', '1', 30, ['linux'], ['__cuda >=12']],
  ]);
  assert.deepEqual(ready(packages.get('app')), { linux: '1.0' });
  assert.deepEqual(ready(packages.get('gpu')), {});
});

test('the version for everybody is the newest one that every system has', () => {
  const packages = releases([['x', '1.0', 90, EVERY], ['x', '1.1', 60, EVERY], ['x', '1.2', 30, ['linux', 'windows']], ['x', '1.3', 1, EVERY]]);
  assert.equal(commonVersion(Object.values(packages.get('x').systems), OLD_ENOUGH), '1.1');
});

test('packages are sorted into tools, Python packages and libraries', () => {
  for (const [name, needsPython, details, kind] of [['ripgrep', false, {}, 'tool'], ['r-base', false, {}, 'tool'], ['libgit2', false, {}, 'library'], ['numpy', true, {}, 'python'], ['zlib', false, { run_exports: { 1: {} } }, 'library'],
    ['openssl-static', false, {}, 'library'], ['r-dplyr', false, {}, 'library'], ['httpie', true, undefined, 'python']]) assert.equal(kindOf(name, needsPython, details), kind, name);
});

test('a package is described with its versions, dates and known problems', () => {
  const packages = releases([['httpie', '3.2.4', 100, EVERY, ['python >=3.8']], ['httpie', '3.3', 1, EVERY, ['python >=3.8']], ['python', '3.12', 200, EVERY]]);
  const details = { summary: 'a CLI,\n cURL-like\u202E tool', source_url: 'https://pypi.org/packages/source/h/httpie/httpie-3.2.4.tar.gz', post_link: true };
  const tool = describePackage('httpie', packages.get('httpie'), details, vulnerabilities, OLD_ENOUGH);
  assert.equal(tool.about, 'a CLI, cURL-like tool');
  assert.deepEqual([tool.kind, tool.hasScript, tool.problems], ['python', true, ['CVE-2023-48052']]);
  assert.deepEqual(tool.newer, { version: '3.3', day: daysAgo(1) / DAY, problems: [] });
  const read = readRow(JSON.parse(JSON.stringify(packRow(tool))), 'conda:');
  assert.deepEqual(read, { id: 'conda:httpie', name: 'httpie', about: tool.about, systems: EVERY, kind: 'python', hasScript: true, versions: tool.versions, day: daysAgo(100) / DAY, problems: tool.problems, newer: tool.newer, words: [], shared: '3.2.4' });
});

test('version lines hold the newest release of each, per system', () => {
  const packages = releases([['node', '26.1.0', 200, EVERY], ['node', '26.15.1', 9, EVERY], ['node', '26.16.0', 1, EVERY], ['node', '25.9.0', 100, EVERY], ['node', '24.24.0', 40, EVERY], ['node', '24.25.0', 9, ['linux']], ['node', '28.0.0', 20, EVERY], ['node', '29.0.0a1', 20, EVERY]]);
  const lines = versionLines(packages.get('node'), 'even', vulnerabilities, {}, OLD_ENOUGH, NOW);
  assert.deepEqual(lines.map(({ line, versions }) => [line, versions.linux, versions.windows]), [['28', '28.0.0', '28.0.0'], ['26', '26.15.1', '26.15.1'], ['24', '24.25.0', '24.24.0']]);
  assert.equal(recommendedLine('even', lines), '26');
  const row = packPopular({ systems: EVERY, versions: { linux: '28.0.0', macos: '28.0.0', windows: '28.0.0' }, day: 1, problems: [], shared: '28.0.0', lines, recommended: '26' });
  const read = readPopular(JSON.parse(JSON.stringify(row)));
  assert.deepEqual(read.lines[2], { line: '24', systems: EVERY, versions: { linux: '24.25.0', macos: '24.24.0', windows: '24.24.0' }, day: lines[2].day, problems: undefined });
  assert.equal(read.recommended, '26');
});

test('versions from mise count only when they are plain releases that are old enough', () => {
  const parts = systemsFromMise([{ version: '3.14.1', released: daysAgo(30) }, { version: '3.15.0', released: daysAgo(1) }, { version: '3.16-dev' }, { version: 'miniconda3-24' }], EVERY, OLD_ENOUGH);
  assert.equal(parts.windows.ready, '3.14.1');
  assert.equal(systemsFromMise([{ version: 'nightly' }], EVERY, OLD_ENOUGH), undefined);
});

test('a program that both sources have is listed once', () => {
  const packages = new Map([['vale', 'A syntax-aware linter for prose'], ['reg', 'Clever dispatch'], ['ripgrep', 'Searches files']].map(([name, about]) => [name, { name, about, kind: 'python', words: [] }]));
  const origins = new Map([['ripgrep', { repository: 'burntsushi/ripgrep' }], ['reg', { repository: 'morepath/reg' }]]);
  const rows = describeRegistry([
    { short: 'vale', backends: ['aqua:vale-cli/vale'], bins: ['vale'], description: 'A markup-aware linter for prose' },
    { short: 'reg', backends: ['aqua:genuinetools/reg'], bins: ['reg'], description: 'Docker registry command line client' },
    { short: 'rg', backends: ['aqua:BurntSushi/ripgrep'], bins: ['rg'], description: 'Fast grep' },
    { short: 'only-npm', backends: ['npm:only-npm'], description: 'From a source that is not allowed' },
    { short: 'kubectx', backends: ['npm:x', 'aqua:ahmetb/kubectx'], aliases: ['ctx'], description: 'Switches clusters' },
    { short: 'node', backends: ['core:node'], description: 'Already in the popular list' },
  ], packages, origins, [{ id: 'node' }]);
  assert.deepEqual(rows.map(({ name, words }) => [name, words]), [['reg', []], ['kubectx', ['ctx']]]);
  assert.deepEqual([packages.get('ripgrep').words, packages.get('ripgrep').kind], [['rg'], 'tool']);
  assert.ok(soundAlike('Live reload for Go apps', 'live reload for go') && !soundAlike('Clever dispatch', 'Docker registry client'));
});

test('a list that looks wrong is not published', () => {
  const row = (name, more = {}) => packRow({ name, about: 'x', kind: 'tool', systems: EVERY, versions: { linux: '1', macos: '1', windows: '1' }, ...more });
  const good = {
    popular: { tools: { 'conda:tool-1': packPopular({ systems: EVERY, versions: { linux: '1', macos: '1', windows: '1' } }) } },
    packages: { conda: Array.from({ length: 30_000 }, (_, i) => row(`tool-${i}`)), mise: Array.from({ length: 300 }, (_, i) => row(`other-${i}`)) },
  };
  const change = (source, extra) => ({ ...good, packages: { ...good.packages, [source]: [...good.packages[source], ...extra] } });
  const tools = [{ id: 'conda:tool-1' }];
  assert.doesNotThrow(() => checkList(good, tools, []));
  assert.throws(() => checkList(good, tools, ['conda:gone']), /no system can install these popular tools: conda:gone/);
  assert.throws(() => checkList(good, [{ id: 'conda:missing' }], []), /not in the full list/);
  assert.throws(() => checkList({ ...good, packages: { ...good.packages, conda: good.packages.conda.slice(0, 100) } }, tools, []), /only 100 packages/);
  assert.throws(() => checkList(change('conda', [row('tool-5')]), tools, []), /listed twice/);
  assert.throws(() => checkList(change('conda', [row('a;b')]), tools, []), /not an allowed name/);
  assert.throws(() => checkList(change('mise', [row('npm:x')]), tools, []), /not an allowed name/);
  assert.throws(() => checkList(change('conda', [row('long', { about: 'x'.repeat(300) })]), tools, []), /not plain text/);
  assert.throws(() => checkList(change('conda', [row('odd', { problems: ['javascript:alert(1)<'] })]), tools, []), /problem/);
});
