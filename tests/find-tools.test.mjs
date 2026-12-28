import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { allTools, popularTools } from '../src/core/catalog.js';
import { matchTools, readNames } from '../src/core/import.js';
import { FORMAT, KINDS, SYSTEMS, packPopular, packRow } from '../src/core/list.js';
import { closest, prepare, search as searchPrepared } from '../src/core/search.js';
import { exactVersion, isExact, lineOf, whatYouGet } from '../src/core/versions.js';

const written = JSON.parse(await readFile(new URL('../data/tools.json', import.meta.url), 'utf8'));
const every = (version) => ({ linux: version, macos: version, windows: version });

const NODE = {
  systems: SYSTEMS, versions: every('26.15.1'), day: 20800, problems: [], shared: '26.15.1', recommended: '26',
  lines: [
    { line: '26', systems: SYSTEMS, versions: every('26.15.1'), day: 20800, problems: [] },
    { line: '24', systems: SYSTEMS, versions: every('24.24.0'), day: 20790, problems: ['CVE-2026-1'] },
  ],
};
const PYTHON = {
  systems: SYSTEMS, versions: every('3.15.3'), day: 20795, problems: [], shared: '3.15.3',
  lines: ['3.15', '3.12', '3.1'].map((line) => ({ line, systems: SYSTEMS, versions: every(`${line}.3`), day: 20795, problems: [] })),
};
const POSTGRES = {
  systems: SYSTEMS, versions: { linux: '19.1', macos: '19.0', windows: '19.1' }, day: 20795, shared: '19.0',
  lines: [
    { line: '19', systems: SYSTEMS, versions: { linux: '19.1', macos: '19.0', windows: '19.1' }, day: 20795, problems: [] },
    { line: '16', systems: ['linux', 'macos'], versions: { linux: '16.16', macos: '16.16' }, day: 20795, problems: [] },
  ],
};
const JAVA = { ...PYTHON, lines: ['25', '21'].map((line) => ({ line, systems: SYSTEMS, versions: every(`${line}.0.1`), day: 20795, problems: [] })) };
const special = { 'node': NODE, 'python': PYTHON, 'conda:postgresql': POSTGRES, 'conda:openjdk': JAVA };
const popularList = {
  format: FORMAT,
  tools: Object.fromEntries(written.tools.filter((tool) => !tool.id.startsWith('manual:'))
    .map((tool) => [tool.id, packPopular(special[tool.id] ?? { systems: SYSTEMS, versions: every('1.0'), day: 20795, problems: [], shared: '1.0' })])),
};
const row = (name, about, kind = 'tool', words = []) => packRow({ name, about, kind, words, systems: SYSTEMS, versions: every('1.0'), day: 20795 });
const fullList = {
  format: FORMAT,
  conda: [
    row('git', 'distributed version control system'), row('gitdb', 'Git object database', 'python'), row('libgit2', 'Git library', 'library'),
    row('git-crypt', 'Transparent file encryption in git'), row('digits', 'Counts things'), row('bash', 'A shell'), row('coreutils', 'Basic file tools'),
    row('numpy', 'Arrays for Python', 'python'), row('zlib', 'Compression', 'library'), row('miller', 'Like awk for CSV', 'tool', ['mlr']),
  ],
  mise: [row('kubectx', 'Switches between Kubernetes clusters')],
};
const popular = popularTools(written, popularList);
const tools = allTools(popular, fullList);
const tool = (id) => tools.find((one) => one.id === id);
const names = (found) => found.map(({ id }) => id);
const prepared = prepare(tools);
const search = (query) => searchPrepared(prepared, query);

test('every tool that people wrote down is complete', () => {
  const groups = new Set(written.groups.map(({ id }) => id));
  assert.equal(new Set(written.tools.map(({ id }) => id)).size, written.tools.length);
  for (const { id, name, command, group, about, link, systems } of written.tools) {
    assert.ok(name && command && about, id);
    assert.ok(about.length <= 60 && !about.endsWith('.'), `${id}: ${about}`);
    assert.ok(groups.has(group), id);
    assert.equal(Boolean(link), id.startsWith('manual:'), id);
    if (link) assert.match(link, /^https:\/\//);
    for (const system of systems ?? []) assert.ok(SYSTEMS.includes(system), id);
  }
});

test('every kit is made of tools that exist', async () => {
  const kits = JSON.parse(await readFile(new URL('../data/kits.json', import.meta.url), 'utf8'));
  for (const kit of kits) {
    assert.ok(kit.name && kit.about && kit.tools.length > 2, kit.id);
    for (const id of kit.tools) assert.ok(tool(id), `${kit.id}: ${id}`);
  }
});

test('a tool that is in both lists shows up once', () => {
  assert.equal(names(tools).filter((id) => id === 'conda:git').length, 1);
  assert.equal(tool('conda:git').name, 'Git');
  assert.equal(new Set(names(tools)).size, tools.length);
});

test('a list from another version of the page is refused', () => {
  assert.throws(() => popularTools(written, { format: FORMAT + 1, tools: {} }));
  assert.throws(() => allTools(popular, { ...fullList, format: undefined }));
});

test('search finds a tool by its name, its command and its other names', () => {
  for (const [query, id] of [['git', 'conda:git'], ['Git', 'conda:git'], ['rg', 'conda:ripgrep'], ['kubectl', 'conda:kubernetes-client'], ['nodejs', 'node'],
    ['node', 'node'], ['npm', 'node'], ['postgres', 'conda:postgresql'], ['c#', 'dotnet'], ['.net', 'dotnet'], ['mlr', 'conda:miller'], ['java', 'conda:openjdk'],
    ['ripgr', 'conda:ripgrep'], ['github cli', 'conda:gh'], ['kubectx', 'kubectx'], ['docker', 'manual:docker'], ['python', 'python'], ['tldr', 'conda:tealdeer'], ['r', 'conda:r-base']]) {
    assert.equal(names(search(query))[0], id, query);
  }
});

test('search puts tools before packages for programmers', () => {
  const found = names(search('git'));
  assert.ok(found.indexOf('conda:git-crypt') < found.indexOf('conda:gitdb'));
  assert.ok(found.indexOf('conda:gitdb') < found.indexOf('conda:libgit2'));
  assert.ok(found.indexOf('conda:gitdb') < found.indexOf('conda:digits'));
});

test('search looks in descriptions for all the words', () => {
  assert.ok(names(search('encryption git')).includes('conda:git-crypt'));
  assert.ok(names(search('awk csv')).includes('conda:miller'));
  assert.deepEqual(search('nothing has these words'), []);
  assert.deepEqual(search('   '), []);
  assert.deepEqual(search('.*'), []);
});

test('a mistyped name leads to the closest tool', () => {
  assert.equal(closest(prepared, 'ripgrpe').id, 'conda:ripgrep');
  assert.equal(closest(prepared, 'pyhton').id, 'python');
  assert.equal(closest(prepared, 'kubectll').id, 'conda:kubernetes-client');
  assert.equal(closest(prepared, 'zzzzzzzz'), undefined);
  assert.equal(closest(prepared, 'gti'), undefined);
});

test('what you get depends on the line and on the system', () => {
  assert.deepEqual(whatYouGet(tool('node'), undefined, 'linux'), { version: '26.15.1', day: 20800, problems: [], checked: true });
  assert.deepEqual(whatYouGet(tool('node'), '24', 'linux'), { version: '24.24.0', day: 20790, problems: ['CVE-2026-1'], checked: true });
  assert.deepEqual(whatYouGet(tool('node'), '24.24.0', 'windows'), { version: '24.24.0', day: 20790, problems: ['CVE-2026-1'], checked: true });
  assert.deepEqual(whatYouGet(tool('node'), '24.1.0', 'linux'), { version: '24.1.0', checked: false });
  assert.equal(whatYouGet(tool('conda:postgresql'), undefined, 'macos').version, '19.0');
  assert.deepEqual(whatYouGet(tool('conda:postgresql'), '16', 'windows'), { missing: true });
  assert.equal(lineOf(tool('python'), '3.12.3').line, '3.12');
  assert.equal(lineOf(tool('python'), '3.13.1'), undefined);
});

test('an exact version is one that every system has', () => {
  assert.equal(exactVersion(tool('node')), '26.15.1');
  assert.equal(exactVersion(tool('node'), '24'), '24.24.0');
  assert.equal(exactVersion(tool('node'), '24.1.0'), '24.1.0');
  assert.equal(exactVersion(tool('conda:postgresql')), '19.0');
  assert.equal(exactVersion(tool('conda:postgresql'), '19'), undefined);
  assert.equal(exactVersion(tool('conda:postgresql'), '16'), undefined);
  assert.ok(isExact(tool('node'), '24.24.0') && !isExact(tool('node'), '24') && !isExact(tool('node')));
});

const imported = (text) => {
  const { found, also, unknown } = matchTools(readNames(text), tools);
  return { found: found.map(({ tool: { id }, version }) => (version ? `${id}@${version}` : id)), also: also.map((one) => one.tool.id), unknown };
};

test('import reads what winget exports', () => {
  const text = JSON.stringify({ Sources: [{ Packages: [{ PackageIdentifier: 'Git.Git' }, { PackageIdentifier: 'Python.Python.3.12' }, { PackageIdentifier: 'OpenJS.NodeJS.24' },
    { PackageIdentifier: 'EclipseAdoptium.Temurin.21.JDK' }, { PackageIdentifier: 'Docker.DockerDesktop' }, { PackageIdentifier: 'Valve.Steam' }] },
  { Packages: [{ PackageIdentifier: 'PostgreSQL.PostgreSQL.16' }] }] });
  assert.deepEqual(imported(`\uFEFF${text}\r\n`), {
    found: ['conda:git', 'python@3.12', 'node@24', 'conda:openjdk@21', 'manual:docker', 'conda:postgresql@16'], also: [], unknown: ['Valve.Steam'],
  });
});

test('import reads Homebrew lists and Brewfiles', () => {
  assert.deepEqual(imported('git\npython@3.12\nopenjdk@21\nhashicorp/tap/terraform\nwget\n').found, ['conda:git', 'python@3.12', 'conda:openjdk@21', 'conda:terraform', 'conda:wget']);
  assert.deepEqual(imported('tap "homebrew/bundle"\n# tools\nbrew "ripgrep"\nbrew "node@24", link: true\ncask "docker"\nmas "Xcode", id: 497799835\nvscode "a.b"').found, ['conda:ripgrep', 'node@24', 'manual:docker']);
  assert.deepEqual(imported('git 2.43.0\nnode 24.1.0').found, ['conda:git', 'node@24']);
});

test('import reads Linux package lists and keeps system packages apart', () => {
  assert.deepEqual(imported('bash\ncoreutils\ngit\nopenjdk-21-jdk\npython3.12-venv\npython3-pip\npostgresql-16\nlibc6\nzlib'), {
    found: ['conda:git', 'conda:openjdk@21', 'python@3.12', 'conda:postgresql@16'], also: ['conda:bash', 'conda:coreutils'], unknown: ['libc6', 'zlib'],
  });
  assert.deepEqual(imported('git/noble-updates,now 1:2.43.0-1ubuntu7.3 amd64 [installed]\njq/noble,now 1.7.1-3build1 amd64 [installed,automatic]').found, ['conda:git', 'jq']);
  assert.deepEqual(imported('git\t\t\t\tinstall\ncurl\t\t\t\tinstall').found, ['conda:git', 'conda:curl']);
  assert.deepEqual(imported('git 2.43.0-1\nripgrep 14.1.0-1').found, ['conda:git', 'conda:ripgrep']);
});

test('import reads what mise, asdf, Scoop and Chocolatey write', () => {
  assert.deepEqual(imported('min_version = "2026.1.1"\n[settings]\nexperimental = true\n[tools]\nnode = "24"\n"conda:git" = "latest"\npython = ["3.12", "3.15"]\njq = { version = "1.7" }\n[env]\nrust = "1"').found, ['node@24', 'conda:git', 'python@3.12', 'jq']);
  assert.deepEqual(imported('nodejs 24.1.0\npython 3.12.4').found, ['node@24', 'python@3.12']);
  assert.deepEqual(imported('node       24.24.0  ~/.config/mise/config.toml  24\nconda:git  2.56.1   ~/.config/mise/config.toml  latest').found, ['node@24', 'conda:git']);
  assert.deepEqual(imported('{"node":[{"version":"24.24.0","requested_version":"24","installed":true}]}').found, ['node@24']);
  assert.deepEqual(imported('{"buckets":[],"apps":[{"Name":"git","Version":"2.45.0"},{"Name":"python","Version":"3.12.1"}]}').found, ['conda:git', 'python@3.12']);
  assert.deepEqual(imported('<?xml version="1.0"?>\n<packages>\n<package id="git" version="2.45" />\n<package id="nodejs" version="24.2.0" />\n</packages>').found, ['conda:git', 'node@24']);
});

test('import reads names and install commands that were typed or copied', () => {
  assert.deepEqual(imported('git, node  ripgrep; jq').found, ['conda:git', 'node', 'conda:ripgrep', 'jq']);
  assert.deepEqual(imported('sudo apt install -y git jq\nbrew install node@24 gh\nwinget install Git.Git\nmise use -g conda:gh node@26').found, ['conda:git', 'jq', 'node@24', 'conda:gh']);
});

test('import survives anything', () => {
  for (const text of ['', '   ', '{', '[]', 'null', '{"Sources":[null]}', '{"Sources":[{"Packages":[null,{}]}]}', '{"apps":[null]}', '{"a":[]}', '{"a":[null]}', '[tools]', '<script>alert(1)</script>', '\u0000', '= = =', '@', '@@1', '1', '-', 'x'.repeat(100_000)]) {
    assert.doesNotThrow(() => imported(text), text.slice(0, 40));
  }
  assert.deepEqual(imported('__proto__ constructor toString').found, []);
  assert.equal(KINDS.length, 3);
});
