import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';

import { readAqua } from '../jobs/lib/aqua.mjs';
import { describePackage, describeRegistry, foundInMise, kindOf, leaveOut, linesOf, recommendedLine, soundAlike, versionLines } from '../jobs/lib/assemble.mjs';
import { checkList } from '../jobs/lib/check-list.mjs';
import { settle } from '../jobs/lib/computers.mjs';
import { Releases, commonVersion } from '../jobs/lib/conda.mjs';
import { eachRecord } from '../jobs/lib/records.mjs';
import { Vulnerabilities } from '../jobs/lib/vulnerabilities.mjs';
import { filesInZip } from '../jobs/lib/zip.mjs';
import { COMPUTERS, DAY, packPopular, packRow, readApp, readPopular, readRow } from '../src/core/list.js';
import { makeZip } from './make-archives.mjs';

const NOW = Date.UTC(2026, 11, 28);
const OLD_ENOUGH = NOW - 3 * DAY;
const daysAgo = (days) => NOW - days * DAY;
const everywhere = (gets) => Object.fromEntries(COMPUTERS.map((computer) => [computer, gets]));
const sent = (row) => JSON.parse(JSON.stringify(row));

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

const vulnerabilities = new Vulnerabilities();
vulnerabilities.addRegistry('PyPI', makeZip([JSON.stringify({ id: 'GHSA-1', aliases: ['CVE-2023-48052'], affected: [{ package: { ecosystem: 'PyPI', name: 'HTTPie' }, versions: ['3.2.4'], ranges: [] }] })]), new Set(['httpie']));

/** What each kind of computer finds, from rows of name, version, age in days, computers and needs. */
function find(rows) {
  const found = new Map();
  for (const computer of COMPUTERS) {
    const releases = new Releases(computer, OLD_ENOUGH);
    for (const [name, version, days, computers = COMPUTERS, depends = []] of rows) {
      if (computers.includes(computer)) releases.add({ name, version, build: '0', build_number: 0, timestamp: daysAgo(days), depends, size: 1 });
    }
    for (const [name, entry] of settle(releases).packages) found.set(name, { ...found.get(name), [computer]: entry });
  }
  return found;
}
const ready = (entries) => Object.fromEntries(Object.entries(entries ?? {}).map(([computer, entry]) => [computer, entry.ready]));

test('a new release waits three days, and test releases are never chosen', () => {
  const found = find([['git', '2.55', 60], ['git', '2.56', 10], ['git', '2.57', 1], ['git', '3.0.0rc1', 20], ['new', '1.0', 1]]);
  assert.deepEqual(ready(found.get('git')), everywhere('2.56'));
  assert.equal(found.get('new'), undefined);
});

test('a computer is left out when the newest version does not run there', () => {
  // Ansible once said it ran everywhere and later said it does not run on Windows. mise takes the newest one.
  const { 'windows-x64': windows, ...others } = everywhere('15.0');
  assert.deepEqual(ready(find([['ansible', '9.0', 400], ['ansible', '15.0', 30, COMPUTERS, ['__unix']]]).get('ansible')), others);
});

test('a computer is left out when something the package needs is missing there', () => {
  const found = find([
    ['app', '1.0', 30, COMPUTERS, ['helper >=2', 'python >=3.10']], ['helper', '1.5', 30, ['windows-x64']], ['helper', '2.1', 30, ['linux-x64', 'macos-arm64'], ['deep']],
    ['deep', '1', 30, ['linux-x64']], ['python', '3.12.1', 30], ['gpu', '1', 30, ['linux-x64'], ['__cuda >=12']],
  ]);
  assert.deepEqual(ready(found.get('app')), { 'linux-x64': '1.0' });
  assert.equal(found.get('gpu'), undefined);
});

test('the version for everybody is the newest one that every computer has', () => {
  const found = find([['x', '1.0', 90], ['x', '1.1', 60], ['x', '1.2', 30, ['linux-x64', 'windows-x64']], ['x', '1.3', 1]]);
  assert.equal(commonVersion(Object.values(found.get('x')), OLD_ENOUGH), '1.1');
});

test('packages are sorted into tools, Python packages and libraries', () => {
  for (const [name, needsPython, details, kind] of [['ripgrep', false, {}, 'tool'], ['r-base', false, {}, 'tool'], ['libgit2', false, {}, 'library'], ['numpy', true, {}, 'python'], ['zlib', false, { run_exports: { 1: {} } }, 'library'],
    ['openssl-static', false, {}, 'library'], ['r-dplyr', false, {}, 'library'], ['httpie', true, undefined, 'python']]) assert.equal(kindOf(name, needsPython, details), kind, name);
});

test('a package is described for every kind of computer, and comes out of its row as it went in', () => {
  const found = find([['httpie', '3.2.4', 100, COMPUTERS, ['python >=3.8']], ['httpie', '3.2.5', 50, ['linux-x64', 'windows-x64'], ['python']], ['httpie', '3.3', 1, COMPUTERS, ['python >=3.8']], ['python', '3.12', 200]]);
  const details = { summary: 'a CLI,\n cURL-like\u202E tool', post_link: true };
  const tool = describePackage('httpie', found.get('httpie'), details, vulnerabilities, OLD_ENOUGH, { registry: 'PyPI', name: 'httpie' });
  const newer = { version: '3.3', day: daysAgo(1) / DAY, problems: [] };
  const old = { version: '3.2.4', day: daysAgo(100) / DAY, problems: ['CVE-2023-48052'], newer, id: undefined };
  const on = { ...everywhere(old), 'linux-x64': { ...old, version: '3.2.5', day: daysAgo(50) / DAY, problems: [] } };
  on['windows-x64'] = on['linux-x64'];
  assert.deepEqual(readRow(sent(packRow(tool)), 'conda:'), { id: 'conda:httpie', name: 'httpie', about: 'a CLI, cURL-like tool', kind: 'python', hasScript: true, on, words: [], shared: '3.2.4' });
});

test('a row stays short when all computers get the same', () => {
  const on = everywhere({ version: '1.0', day: 20000, problems: [] });
  assert.deepEqual(packRow({ name: 'fd', about: 'Finds files', kind: 'tool', on }), ['fd', 31, '1.0', 20000, 'Finds files', 1]);
  assert.deepEqual(readRow(['fd', 31, '1.0', 20000, 'Finds files', 1], 'conda:').shared, '1.0');
  const odd = packRow({ name: 'fd', about: '', kind: 'library', on: { ...on, 'windows-x64': { id: 'fd' } } });
  assert.deepEqual(odd, ['fd', 31 | (2 << 5), '1.0', 20000, '', 1, 0, 0, [[4, 0, 0, 0, 0, 'fd']]]);
  assert.deepEqual(readRow(odd, 'conda:').on['windows-x64'], { version: undefined, day: undefined, problems: undefined, newer: undefined, id: 'fd' });
});

test('the list says which packages winget does not find again', () => {
  const windows = (id) => ({ 'windows-x64': { id: `winget:${id}`, version: '1', hidden: true } });
  const marks = ({ on }) => Object.entries(on).map(([computer, { hidden }]) => [computer, hidden]);
  const app = (on) => marks(readApp(sent(packRow({ name: 'Godot', about: '', kind: 'app', on }))));
  assert.deepEqual(app(windows('GodotEngine.GodotEngine')), [['windows-x64', true]]);
  assert.deepEqual(app({ ...windows('GodotEngine.GodotEngine'), 'macos-arm64': { id: 'brew-cask:godot', version: '1' }, 'macos-x64': { id: 'brew-cask:godot', version: '1' } }), [['macos-arm64', undefined], ['windows-x64', true], ['macos-x64', undefined]]);
  const php = readPopular(sent(packPopular({ on: { ...windows('PHP.PHP.8.6'), 'linux-x64': { version: '8.6.1' } }, lines: [{ line: '8.5', on: windows('PHP.PHP.8.5') }] })));
  assert.deepEqual([marks(php), marks(php.lines[0])], [[['linux-x64', undefined], ['windows-x64', true]], [['windows-x64', true]]]);
});

test('version lines hold the newest release of each, for each computer', () => {
  const found = find([['node', '26.1.0', 200], ['node', '26.15.1', 9], ['node', '26.16.0', 1], ['node', '25.9.0', 100], ['node', '24.24.0', 40], ['node', '24.25.0', 9, ['linux-x64']], ['node', '28.0.0', 20], ['node', '29.0.0a1', 20]]);
  const lines = versionLines(Object.fromEntries(Object.entries(found.get('node')).map(([computer, { versions }]) => [computer, linesOf(versions, 'even', OLD_ENOUGH)])), vulnerabilities, {}, NOW);
  assert.deepEqual(lines.map(({ line, on }) => [line, on['linux-x64'].version, on['windows-x64'].version]), [['28', '28.0.0', '28.0.0'], ['26', '26.15.1', '26.15.1'], ['24', '24.25.0', '24.24.0']]);
  assert.equal(recommendedLine('even', lines), '26');

  const on = everywhere({ version: '28.0.0', day: 1, problems: [], along: [3, 50, 1] });
  lines[2].on['macos-x64'].along = [2, 40];
  const read = readPopular(sent(packPopular({ on, shared: '28.0.0', lines, recommended: '26' })));
  assert.deepEqual([read.on['macos-arm64'].along, read.recommended, read.shared, 'twin' in read], [[3, 50, 1], '26', '28.0.0', false]);
  assert.deepEqual(read.lines[2].on['linux-x64'], { version: '24.25.0', day: daysAgo(9) / DAY, problems: undefined, newer: undefined, id: undefined });
  assert.deepEqual([read.lines[2].on['macos-x64'].version, read.lines[2].on['macos-x64'].along], ['24.24.0', [2, 40]]);
  const { twin } = readPopular(sent(packPopular({ on, lines: [], twin: { on: { 'linux-x64': { version: '27.0.0' } }, lines: [{ line: '27', on: { 'linux-x64': { version: '27.0.0' } } }] } })));
  assert.deepEqual([Object.keys(twin.on), twin.on['linux-x64'].version, twin.lines[0].line, twin.lines[0].on['linux-x64'].version], [['linux-x64'], '27.0.0', '27', '27.0.0']);

  // winget has a package for each line of PHP, and some lines that conda-forge does not have.
  const inStore = ['8.6', '8.4'].map((line) => ({ line, on: { 'windows-x64': { id: `winget:PHP.PHP.${line}`, version: `${line}.1` } } }));
  const php = versionLines({ 'linux-x64': linesOf(new Map([['8.6.0', daysAgo(30)], ['8.5.9', daysAgo(300)]]), 'minor', OLD_ENOUGH) }, vulnerabilities, {}, NOW, inStore);
  assert.deepEqual(php.map(({ line, on, settled }) => [line, settled, ...Object.values(on).map(({ id, version }) => id ?? version)]), [
    ['8.6', false, 'winget:PHP.PHP.8.6', '8.6.0'], ['8.5', true, '8.5.9'], ['8.4', false, 'winget:PHP.PHP.8.4'],
  ]);
});

test('versions from mise count only when they are plain releases that are old enough', () => {
  const found = foundInMise([{ version: '3.14.1', released: daysAgo(30) }, { version: '3.15.0', released: daysAgo(1) }, { version: '3.16-dev' }, { version: 'miniconda3-24' }], ['windows-x64'], OLD_ENOUGH);
  assert.deepEqual(ready(found), { 'windows-x64': '3.14.1' });
  assert.equal(foundInMise([{ version: 'nightly' }], COMPUTERS, OLD_ENOUGH), undefined);
});

test('the list of ready-made downloads says which computers they are for', () => {
  const tools = readAqua(`
packages:
  - {type: github_release, repo_owner: Good, repo_name: Tool, description: Runs everywhere, files: [{name: gt}], search_words: [cloud]}
  - {type: github_release, repo_owner: a, repo_name: unix, supported_envs: [linux, darwin]}
  - {type: github_release, repo_owner: a, repo_name: intel-only, supported_envs: [darwin, amd64], rosetta2: true}
  - {type: http, name: vendor.com/cli, repo_owner: a, repo_name: cli}
  - {type: go_install, repo_owner: a, repo_name: from-source}
  - {type: github_release, repo_owner: a, repo_name: gone, no_asset: true}
  - type: github_release
    repo_owner: a
    repo_name: moved
    version_constraint: "false"
    version_overrides:
      - {version_constraint: semver("<= 1.4"), supported_envs: [linux]}
      - {version_constraint: "true", supported_envs: [windows/amd64]}
  - {type: github_release, repo_owner: a, repo_name: only-old, version_constraint: semver("< 2.0")}
`);
  assert.deepEqual(tools.map(({ id, computers }) => [id, computers.join(' ')]), [
    ['Good/Tool', COMPUTERS.join(' ')], ['a/unix', 'linux-x64 macos-arm64 linux-arm64 macos-x64'], ['a/intel-only', 'linux-x64 windows-x64 macos-x64'],
    ['vendor.com/cli', COMPUTERS.join(' ')], ['a/moved', 'windows-x64'],
  ]);
  assert.deepEqual([tools[0].short, tools[0].repository, tools[0].words, tools[3].repository], ['tool', 'good/tool', ['gt', 'cloud'], 'a/cli']);
});

test('a download that Windows cannot start is not offered there', () => {
  const tools = readAqua(`
packages:
  - {type: github_release, repo_owner: a, repo_name: plain, asset: "plain-{{.OS}}", format: raw}
  - {type: github_release, repo_owner: a, repo_name: bare, asset: "bare-{{.OS}}", format: raw, complete_windows_ext: false}
  - {type: github_release, repo_owner: a, repo_name: bare-without-format, asset: "bare-{{.OS}}", complete_windows_ext: false}
  - {type: http, repo_owner: a, repo_name: bare-page, url: "https://example.com/bare", format: raw, complete_windows_ext: false}
  - {type: github_release, repo_owner: a, repo_name: exe, asset: "exe-{{.OS}}", format: raw, complete_windows_ext: false, overrides: [{goos: darwin, asset: mac}, {goos: windows, goarch: arm64, asset: arm}, {goos: windows, asset: exe.exe}]}
  - {type: github_release, repo_owner: a, repo_name: archive, asset: "archive-{{.OS}}.tar.gz", complete_windows_ext: false}
  - {type: github_release, repo_owner: a, repo_name: zip, asset: "zip-{{.OS}}.{{.Format}}", format: tar.gz, complete_windows_ext: false, overrides: [{goos: windows, format: zip}]}
  - {type: github_release, repo_owner: a, repo_name: java, asset: java-all.jar}
  - {type: github_content, repo_owner: a, repo_name: script, path: script}
  - {type: github_archive, repo_owner: a, repo_name: source}
`);
  const [on, off] = [true, false].map((there) => tools.filter(({ computers }) => computers.includes('windows-x64') === there).map(({ short }) => short));
  assert.deepEqual([on, off], [['plain', 'exe', 'archive', 'zip'], ['bare', 'bare-without-format', 'bare-page', 'java', 'script', 'source']]);
  assert.ok(tools.every(({ computers }) => computers.length === COMPUTERS.length - (computers.includes('windows-x64') ? 0 : 1)));
});

test('a program that two sources have is listed once, and the second one fills the gaps', () => {
  const unix = { 'linux-x64': { version: '1' }, 'macos-arm64': { version: '1' } };
  const packages = new Map([['vale', 'A syntax-aware linter for prose'], ['reg', 'Clever dispatch'], ['ripgrep', 'Searches files'], ['helix', 'An editor'], ['dust-disk', 'Shows disk use']].map(([name, about]) => [name, { name, about, kind: 'python', words: [], on: { ...unix } }]));
  const origins = new Map([['ripgrep', { project: 'burntsushi/ripgrep' }], ['reg', { project: 'morepath/reg' }], ['helix', { project: 'helix-editor/helix' }], ['dust-disk', { registry: 'crates.io', name: 'du-dust' }]]);
  const aqua = [['vale-cli/vale'], ['genuinetools/reg'], ['BurntSushi/ripgrep', ['linux-x64']], ['ahmetb/kubectx', ['linux-x64', 'windows-x64']], ['helix-editor/helix'], ['Owner/unknown', ['macos-x64']], ['node/node']]
    .map(([id, computers = COMPUTERS]) => ({ id, short: id.split('/')[1].toLowerCase(), about: `About ${id}`, repository: id.toLowerCase(), computers, commands: [], words: [] }));
  const rows = describeRegistry([
    { short: 'vale', backends: ['aqua:vale-cli/vale'], bins: ['vale'], description: 'A markup-aware linter for prose' },
    { short: 'reg', backends: ['aqua:genuinetools/reg'], bins: ['reg'], description: 'Docker registry command line client' },
    { short: 'rg', backends: ['aqua:BurntSushi/ripgrep'], bins: ['rg'], description: 'Fast grep' },
    { short: 'only-npm', backends: ['npm:only-npm'], description: 'From a source that is not allowed' },
    { short: 'kubectx', backends: ['npm:x', 'aqua:ahmetb/kubectx'], aliases: ['ctx'], description: 'Switches clusters' },
    { short: 'dust', backends: ['cargo:du-dust'], bins: ['dust'], description: 'Known by its name in the registry of Rust' },
    { short: 'node', backends: ['core:node', 'aqua:node/node'], description: 'Already in the popular list' },
  ], aqua, packages, origins, [{ id: 'node' }, { id: 'conda:helix' }]);
  assert.deepEqual(rows.map(({ name, id, words, on }) => [name, id, words, Object.keys(on).length]), [['reg', 'reg', [], 5], ['kubectx', 'kubectx', ['ctx'], 2], ['Owner/unknown', 'aqua:Owner/unknown', ['unknown'], 1]]);
  assert.deepEqual([packages.get('ripgrep').words, packages.get('ripgrep').kind, packages.get('dust-disk').words], [['rg'], 'tool', ['dust']]);
  assert.deepEqual(packages.get('ripgrep').on, unix);
  assert.deepEqual(packages.get('helix').on, { ...unix, 'windows-x64': { id: 'aqua:helix-editor/helix' }, 'linux-arm64': { id: 'aqua:helix-editor/helix' }, 'macos-x64': { id: 'aqua:helix-editor/helix' } });
  assert.deepEqual(packages.get('vale').on['windows-x64'], { id: 'vale' });
  assert.deepEqual(packages.get('reg').on, unix);
  assert.ok(soundAlike('Live reload for Go apps', 'live reload for go') && !soundAlike('Clever dispatch', 'Docker registry client'));
});

test('a package that nobody can use on some system comes from mise there', () => {
  const java = { id: 'conda:openjdk', same: ['mise:java'], skip: { macos: 'path' } };
  const found = new Map([['openjdk', everywhere({ ready: '25' })], ['maven', everywhere({ ready: '3' })]]);
  leaveOut(found, [java, { id: 'conda:maven' }, { id: 'node' }]);
  assert.deepEqual([...found.values()].map((entries) => Object.keys(entries)), [['linux-x64', 'windows-x64', 'linux-arm64'], COMPUTERS]);
  const packages = new Map([['openjdk', { name: 'openjdk', about: 'Java', kind: 'tool', words: [], on: { ...found.get('openjdk') } }]]);
  assert.deepEqual(describeRegistry([{ short: 'java', backends: ['core:java'], description: 'Java' }], [], packages, new Map(), [java]), []);
  assert.deepEqual(packages.get('openjdk').on, { ...found.get('openjdk'), 'macos-arm64': { id: 'java' }, 'macos-x64': { id: 'java' } });
});

test('a list that looks wrong is not published', () => {
  const on = everywhere({ version: '1' });
  const row = (name, more = {}) => packRow({ name, about: 'x', kind: 'tool', on, ...more });
  const many = (name, number, make) => Array.from({ length: number }, (_, i) => make(`${name}${i}`));
  const tables = { parts: [['zlib', '1', ['CVE-1']]], sets: [[], [0]] };
  const sums = Object.fromEntries(many('tool-', 30_000, (name) => [name, [3, 5, 1, 1]]));
  const app = (name, windows, cask, more = {}) => packRow({ name, about: 'x', kind: 'app', on: { ...(windows && { 'windows-x64': { id: windows } }), ...(cask && { 'macos-arm64': { id: cask, version: '1' } }) }, ...more });
  const good = {
    popular: { ...tables, tools: { 'conda:tool-1': packPopular({ on: everywhere({ version: '1', along: [3, 5, 1, 1] }) }) } },
    packages: { conda: many('tool-', 30_000, row), mise: many('other-', 300, row), aqua: many('owner/tool-', 1000, row) },
    apps: { apps: [...many('App', 9_000, (name) => app(name, `winget:Some.${name}`)), ...many('Both', 3_000, (name) => app(name, `winget:Some.${name}`, `brew-cask:${name.toLowerCase()}`))] },
    along: everywhere({ ...tables, tools: sums }),
  };
  const more = (source, ...extra) => ({ ...good, packages: { ...good.packages, [source]: [...good.packages[source], ...extra] } });
  const withApps = (...extra) => ({ ...good, apps: { apps: [...good.apps.apps, ...extra] } });
  const alongOn = (computer, change) => ({ ...good, along: { ...good.along, [computer]: { ...good.along[computer], ...change } } });
  const tools = [{ id: 'conda:tool-1' }];
  assert.doesNotThrow(() => checkList(good, tools, []));
  assert.doesNotThrow(() => checkList(more('conda', row('gap', { on: { ...on, 'windows-x64': { id: 'aqua:Owner/gap' } } })), tools, []));
  for (const [list, reason, known = tools, missing = []] of [
    [good, /no system can install these popular tools: conda:gone/, tools, ['conda:gone']],
    [good, /not in the full list/, [{ id: 'conda:missing' }]],
    [{ ...good, packages: { ...good.packages, conda: good.packages.conda.slice(0, 100) } }, /only 100 packages/],
    [more('conda', row('tool-5')), /listed twice/],
    [more('conda', row('a;b')), /not an allowed name/],
    [more('mise', row('npm:x')), /not an allowed name/],
    [more('aqua', row('owner/tool;rm')), /not an allowed name/],
    [more('conda', row('nowhere', { on: {} })), /works nowhere/],
    [more('conda', row('odd', { on: { ...on, 'windows-x64': { id: 'npm:x' } } })), /a name on windows-x64 that is not allowed/],
    [more('conda', row('long', { about: 'x'.repeat(300) })), /not plain text/],
    [more('conda', row('odd', { on: everywhere({ version: '1', problems: ['javascript:alert(1)<'] }) })), /problem/],
    [{ ...good, apps: { apps: good.apps.apps.slice(9_001) } }, /only 2999 apps for windows/],
    [withApps(app('Twice', 'winget:Some.App5')), /winget:Some.App5 is listed twice/],
    [withApps(app('Odd', 'winget:Some.App;id')), /the app "Odd" has a name that is not allowed/],
    [withApps(app('Odd', 'brew-cask:odd')), /the app "Odd" has a name that is not allowed/],
    [withApps(app('Nowhere')), /the app "Nowhere" has a name that is not allowed/],
    [withApps(app('Long', 'winget:Some.Long', undefined, { about: 'x'.repeat(300) })), /winget:Some.Long has a description that is not plain text/],
    [alongOn('macos-x64', { tools: {} }), /only 0 of 30000 packages have an answer/],
    [alongOn('macos-x64', { tools: { ...sums, 'tool-1': [1, 5, 0, 7] } }), /a count is wrong/],
    [alongOn('macos-x64', { tools: { ...sums, unheard: [1, 5] } }), /something that is not in the list/],
    [alongOn('macos-x64', { sets: [[], [9]] }), /something that is not there/],
    [alongOn('macos-x64', { parts: [['zlib', '1;', ['CVE-1']]] }), /not named right/],
  ]) assert.throws(() => checkList(list, known, missing), reason);
});
