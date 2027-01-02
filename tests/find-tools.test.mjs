import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { allTools, byId, checkFormat, idsOf, lookAt, popularTools } from '../src/core/catalog.js';
import { matchTools, readNames } from '../src/core/import.js';
import { COMPUTERS, FORMAT, SYSTEMS, packPopular, packRow } from '../src/core/list.js';
import { STORES, isFromStore, isToolId } from '../src/core/names.js';
import { closest, prepare, search as searchPrepared } from '../src/core/search.js';
import { exactVersion, isExact, lineOf, whatYouGet } from '../src/core/versions.js';

const written = JSON.parse(await readFile(new URL('../data/tools.json', import.meta.url), 'utf8'));
/** The same for every kind of computer, except for the ones that are given. */
const every = (version, more = {}, except = {}) => ({ ...Object.fromEntries(COMPUTERS.map((computer) => [computer, { version, day: 20795, problems: [], ...more }])), ...except });
const line = (name, on) => ({ line: name, on: typeof on === 'string' ? every(on) : on });
const mac = (version) => ({ 'macos-arm64': { version, day: 20795, problems: [] }, 'macos-x64': { version, day: 20795, problems: [] } });

const NODE = { on: every('26.15.1', { day: 20800, along: undefined }), recommended: '26', lines: [line('26', every('26.15.1', { day: 20800 })), line('24', every('24.24.0', { day: 20790, problems: ['CVE-2026-1'] }))] };
const PYTHON = { on: every('3.15.3'), lines: ['3.15', '3.12', '3.1'].map((name) => line(name, `${name}.3`)) };
const POSTGRES = { on: every('19.1', {}, mac('19.0')), shared: '19.0', lines: [line('19', every('19.1', {}, mac('19.0'))), line('16', { ...mac('16.16'), 'linux-x64': { version: '16.16', day: 20795, problems: [] } })] };
const JAVA = { on: every('25.0.1'), lines: ['25', '21'].map((name) => line(name, `${name}.0.1`)) };
const GIT = { on: every('2.56.1', { along: [25, 62, 12, 1] }, { 'windows-x64': { version: '2.56.1', day: 20795, problems: [], along: [0, 90] } }) };
const special = { 'node': NODE, 'python': PYTHON, 'conda:postgresql': POSTGRES, 'conda:openjdk': JAVA, 'conda:git': GIT };
/** An app under the names that it has in winget, in Homebrew's list and on Flathub. */
const inStores = (version, winget, cask, flatpak) => ({
  ...(winget && { 'windows-x64': { id: `winget:${winget}`, version } }),
  ...(cask && { 'macos-arm64': { id: `brew-cask:${cask}`, version }, 'macos-x64': { id: `brew-cask:${cask}`, version } }),
  ...(flatpak && { 'linux-x64': { id: `flatpak-user:${flatpak}` } }),
});
const popularList = {
  format: FORMAT,
  tools: Object.fromEntries(written.tools.map((tool) => [tool.id, packPopular(special[tool.id] ?? { on: isFromStore(tool.id) ? inStores('1.0', tool.id.split(':')[1], tool.cask, tool.flatpak) : every('1.0') })])),
  parts: [['perl', '5.44.0', ['CVE-2026-9']]],
  sets: [[], [0]],
};
const row = (name, about, kind = 'tool', words = [], on = every('1.0')) => packRow({ name, about, kind, words, on });
const fullList = {
  format: FORMAT,
  conda: [
    row('git', 'distributed version control system'), row('gitdb', 'Git object database', 'python'), row('libgit2', 'Git library', 'library'),
    row('git-crypt', 'Transparent file encryption in git'), row('digits', 'Counts things'), row('bash', 'A shell'), row('coreutils', 'Basic file tools'),
    row('numpy', 'Arrays for Python', 'python'), row('zlib', 'Compression', 'library'), row('miller', 'Like awk for CSV', 'tool', ['mlr']),
    row('sponge', 'Soaks up input', 'tool', [], every('1.0', {}, { 'windows-x64': { id: 'aqua:Owner/sponge' } })),
  ],
  mise: [row('kubectx', 'Switches between Kubernetes clusters', 'tool', [], every(undefined, { day: undefined, problems: undefined }))],
  aqua: [row('FiloSottile/yubikey-agent', 'Keeps SSH keys on a YubiKey', 'tool', ['yubikey-agent'], every(undefined, { day: undefined, problems: undefined })), row('someone/coreutils', 'Rewritten', 'tool', ['coreutils'])],
};
const appList = {
  format: FORMAT,
  apps: [
    row('Steam', 'Video games', 'app', [], inStores('2.1', 'Valve.Steam', 'steam', 'com.valvesoftware.Steam')), row('Git Extensions', 'Git with windows and buttons', 'app', ['gitextensions'], inStores('6', 'GitExtensionsTeam.GitExtensions')),
    row('Microsoft Edge', 'Web browser', 'app', [], inStores('145.0', 'Microsoft.Edge', 'microsoft-edge')), row('MacTeX', 'Sets text', 'app', [], inStores('2026', undefined, 'mactex')),
    row('微信', 'Messages', 'app', ['wechat'], inStores('4.1', 'Tencent.WeChat', 'wechat')),
  ],
};
const popular = popularTools(written, popularList);
const tools = allTools(popular, fullList, appList);
const tool = (id) => tools.find((one) => one.id === id);
const names = (found) => found.map(({ id }) => id);
const prepared = prepare(tools);
const search = (query) => searchPrepared(prepared, query);

test('every tool that people wrote down is complete', () => {
  const groups = new Set(written.groups.map(({ id }) => id));
  assert.equal(new Set(written.tools.map(({ id }) => id)).size, written.tools.length);
  const named = new Set(written.tools.flatMap(({ id, same = [] }) => [id, ...same.map((one) => one.replace('mise:', ''))]));
  const needed = new Set(written.tools.flatMap((tool) => Object.values(tool.needs ?? {}).flat()));
  for (const { id, name, command, group, about, link, winget, cask, flatpak, needs = {}, skip = {}, note = {} } of written.tools) {
    assert.ok(name && about && isToolId(id), id);
    assert.ok(about.length <= 60 && !about.endsWith('.'), `${id}: ${about}`);
    // Only what other tools need does without a place on the start page.
    assert.ok(group ? groups.has(group) : needed.has(id), id);
    assert.equal(Boolean(command), Boolean(group) && group !== 'apps', id);
    // Whoever cannot get a command-line tool from here needs to know where to get it.
    assert.equal(Boolean(link), Boolean(command) && isFromStore(id), id);
    if (link) assert.match(link, /^https:\/\//);
    for (const [name, store] of [[winget?.replace(/\.\*$/, '.1'), STORES.windows], [cask, STORES.macos], [flatpak, STORES.linux]]) if (name) assert.ok(isToolId(store + name), `${id}: ${name}`);
    for (const [field, values] of [[needs, named], [skip, new Set(['path', 'broken', 'there'])]]) {
      for (const [system, its] of Object.entries(field)) for (const value of [its].flat()) assert.ok(SYSTEMS.includes(system) && values.has(value), `${id}: ${value}`);
    }
    // What a tool needs has to name all of what that needs, in the order in which it is installed.
    for (const [system, its] of Object.entries(needs)) {
      its.forEach((one, i) => {
        const theirs = written.tools.find((tool) => tool.id === one || tool.same?.includes(`mise:${one}`)).needs?.[system] ?? [];
        assert.ok(theirs.every((other) => its.slice(0, i).includes(other)), `${id} needs ${one}, which needs more`);
      });
    }
    if (skip.windows === 'there') assert.match(note.windows, /\.exe/, id);
    if (isFromStore(id)) assert.ok(id.startsWith(STORES.windows) && (cask || !group) && !winget, id);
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
  assert.throws(() => allTools(popular, { ...fullList, format: undefined }, appList));
  assert.throws(() => allTools(popular, fullList, { ...appList, format: FORMAT - 1 }));
  assert.throws(() => checkFormat(undefined));
});

test('an app is one entry, and any of its names leads to it', () => {
  const index = byId(tools);
  const steam = tool('winget:Valve.Steam');
  assert.deepEqual([steam.name, steam.kind, idsOf(steam).length], ['Steam', 'app', 3]);
  for (const id of ['winget:Valve.Steam', 'brew-cask:steam', 'flatpak-user:com.valvesoftware.Steam']) assert.equal(index.get(id), steam, id);
  assert.equal(tool('brew-cask:mactex').name, 'MacTeX');
  assert.deepEqual(lookAt(steam, {}, 'macos-x64'), { id: 'brew-cask:steam', version: '2.1', day: undefined, problems: undefined, newer: undefined, checked: true, alone: true });
  assert.deepEqual(lookAt(steam, { version: '1' }, 'linux-x64').version, undefined);
  assert.deepEqual([lookAt(tool('brew-cask:mactex'), {}, 'windows-x64'), lookAt(tool('winget:Docker.DockerDesktop'), {}, 'linux-x64')], [{ missing: true, byHand: false, isThere: false }, { missing: true, byHand: true, isThere: false }]);
  assert.deepEqual([exactVersion(steam), tool('winget:Docker.DockerDesktop').kind, tool('winget:Mozilla.Firefox').kind], [undefined, 'tool', 'app']);
  // The name of a tool itself counts for more than the name that another one has on some computer.
  const [own, other] = [{ id: 'helix', on: {} }, { id: 'conda:helix', on: { 'windows-x64': { id: 'helix' } } }];
  assert.equal(byId([own, other]).get('helix'), own);
  assert.equal(byId([other]).get('helix'), other);
});

test('search finds a tool by its name, its command and its other names', () => {
  for (const [query, id] of [['git', 'conda:git'], ['Git', 'conda:git'], ['rg', 'conda:ripgrep'], ['kubectl', 'conda:kubernetes-client'], ['nodejs', 'node'],
    ['node', 'node'], ['npm', 'node'], ['postgres', 'conda:postgresql'], ['c#', 'dotnet'], ['.net', 'dotnet'], ['mlr', 'conda:miller'], ['java', 'conda:openjdk'],
    ['ripgr', 'conda:ripgrep'], ['github cli', 'conda:gh'], ['kubectx', 'kubectx'], ['docker', 'winget:Docker.DockerDesktop'], ['python', 'python'], ['tldr', 'conda:tealdeer'], ['r', 'conda:r-base'],
    ['yubikey-agent', 'aqua:FiloSottile/yubikey-agent'], ['filosottile', 'aqua:FiloSottile/yubikey-agent'],
    ['vscode', 'winget:Microsoft.VisualStudioCode'], ['visual studio code', 'winget:Microsoft.VisualStudioCode'], ['chrome', 'winget:Google.Chrome'], ['steam', 'winget:Valve.Steam'], ['valve', 'winget:Valve.Steam'],
    ['微信', 'winget:Tencent.WeChat'], ['wechat', 'winget:Tencent.WeChat'], ['com.valvesoftware', 'winget:Valve.Steam']]) {
    assert.equal(names(search(query))[0], id, query);
  }
});

test('search puts tools before packages for programmers', () => {
  const found = names(search('git'));
  assert.ok(found.indexOf('conda:git-crypt') < found.indexOf('winget:GitExtensionsTeam.GitExtensions'));
  assert.ok(found.indexOf('winget:GitExtensionsTeam.GitExtensions') < found.indexOf('conda:gitdb'));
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

const [LINUX, , WINDOWS] = COMPUTERS;
const short = ({ version, day, problems, checked }) => [version, day, problems, checked];

test('what you get depends on the line and on the computer', () => {
  assert.deepEqual(short(whatYouGet(tool('node'), undefined, LINUX)), ['26.15.1', 20800, [], true]);
  assert.deepEqual(short(whatYouGet(tool('node'), '24', LINUX)), ['24.24.0', 20790, ['CVE-2026-1'], true]);
  assert.deepEqual(short(whatYouGet(tool('node'), '24.24.0', WINDOWS)), ['24.24.0', 20790, ['CVE-2026-1'], true]);
  assert.deepEqual(short(whatYouGet(tool('node'), '24.1.0', LINUX)), ['24.1.0', undefined, undefined, false]);
  assert.equal(whatYouGet(tool('conda:postgresql'), undefined, 'macos-x64').version, '19.0');
  assert.equal(whatYouGet(tool('conda:postgresql'), '16', LINUX).version, '16.16');
  assert.deepEqual([WINDOWS, 'linux-arm64'].map((computer) => whatYouGet(tool('conda:postgresql'), '16', computer)), [{ missing: true }, { missing: true }]);
  assert.equal(lineOf(tool('python'), '3.12.3').line, '3.12');
  assert.equal(lineOf(tool('python'), '3.13.1'), undefined);
});

test('a tool with another name on some computer is installed by that name', () => {
  assert.deepEqual([whatYouGet(tool('conda:sponge'), undefined, WINDOWS).id, whatYouGet(tool('conda:sponge'), undefined, LINUX).id], ['aqua:Owner/sponge', undefined]);
  // An exact version from a link can still be asked for there, but nothing is known about it.
  assert.deepEqual(whatYouGet(tool('conda:sponge'), '1.0', WINDOWS), { version: '1.0', id: 'aqua:Owner/sponge', checked: false });
});

test('what comes along is known for well-known tools at once, and for others when their list is there', () => {
  const along = { [LINUX]: { tools: { miller: [2, 1.5, 1, 1] }, parts: [['zlib', '1.3', ['CVE-2026-8']]], sets: [[], [0]] } };
  assert.deepEqual(lookAt(tool('conda:git'), {}, LINUX).along, { count: 25, size: 62, unchecked: 12, bad: [{ name: 'perl', version: '5.44.0', problems: ['CVE-2026-9'] }] });
  assert.deepEqual(lookAt(tool('conda:git'), {}, WINDOWS).along, { count: 0, size: 90, unchecked: 0, bad: [] });
  assert.equal(lookAt(tool('conda:git'), { version: '2.55' }, LINUX, along).along, undefined);
  assert.deepEqual(lookAt(tool('conda:miller'), {}, LINUX, along).along, { count: 2, size: 1.5, unchecked: 1, bad: [{ name: 'zlib', version: '1.3', problems: ['CVE-2026-8'] }] });
  assert.deepEqual([lookAt(tool('conda:miller'), {}, WINDOWS, along).along, lookAt(tool('conda:miller'), { version: '0.9' }, LINUX, along).along, lookAt(tool('conda:gitdb'), {}, LINUX, along).along], [undefined, undefined, undefined]);
  assert.deepEqual([lookAt(tool('node'), {}, LINUX).alone, lookAt(tool('conda:sponge'), {}, WINDOWS).alone, lookAt(tool('conda:miller'), {}, LINUX).alone], [true, true, undefined]);
});

test('an exact version is one that every computer has', () => {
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
    { PackageIdentifier: 'EclipseAdoptium.Temurin.21.JDK' }, { PackageIdentifier: 'Docker.DockerDesktop' }, { PackageIdentifier: 'Valve.Steam' }, { PackageIdentifier: 'Microsoft.Edge' }, { PackageIdentifier: 'Microsoft.VCRedist.2015+.x64' }] },
  { Packages: [{ PackageIdentifier: 'PostgreSQL.PostgreSQL.16' }, { PackageIdentifier: 'microsoft.visualstudiocode' }, { PackageIdentifier: 'GIMP.GIMP' }, { PackageIdentifier: 'somebody.MILLER' }] }] });
  tool('conda:miller').words.push('somebody.miller');
  // Windows brings Edge along and many programs the C++ runtime, so they are there to choose, but not switched on.
  assert.deepEqual(imported(`\uFEFF${text}\r\n`), {
    found: ['conda:git', 'python@3.12', 'node@24', 'conda:openjdk@21', 'winget:Docker.DockerDesktop', 'winget:Valve.Steam', 'conda:postgresql@16', 'winget:Microsoft.VisualStudioCode', 'winget:GIMP.GIMP.3', 'conda:miller'],
    also: ['winget:Microsoft.Edge', 'winget:Microsoft.VCRedist.2015+.x64'], unknown: [],
  });
});

test('import reads Homebrew lists and Brewfiles', () => {
  assert.deepEqual(imported('git\npython@3.12\nopenjdk@21\nhashicorp/tap/terraform\nwget\n').found, ['conda:git', 'python@3.12', 'conda:openjdk@21', 'conda:terraform', 'conda:wget']);
  assert.deepEqual(imported('tap "homebrew/bundle"\n# tools\nbrew "ripgrep"\nbrew "node@24", link: true\nbrew "hashicorp/tap/terraform"\ncask "docker"\ncask "steam"\ncask "visual-studio-code"\nflatpak "org.gimp.GIMP"\nmas "Xcode", id: 497799835\nvscode "a.b"'), {
    found: ['conda:ripgrep', 'node@24', 'conda:terraform', 'winget:Docker.DockerDesktop', 'winget:Valve.Steam', 'winget:Microsoft.VisualStudioCode', 'winget:GIMP.GIMP.3'], also: [], unknown: [],
  });
  // Without the word "cask" the name could just as well be that of something else.
  assert.deepEqual(imported('steam\nmactex'), { found: [], also: ['winget:Valve.Steam', 'brew-cask:mactex'], unknown: [] });
  assert.deepEqual(imported('git 2.43.0\nnode 24.1.0').found, ['conda:git', 'node@24']);
});

test('import reads Linux package lists and keeps system packages apart', () => {
  assert.deepEqual(imported('bash\ncoreutils\ngit\nopenjdk-21-jdk\npython3.12-venv\npython3-pip\npostgresql-16\nlibc6\nzlib'), {
    found: ['conda:git', 'conda:openjdk@21', 'python@3.12', 'conda:postgresql@16'], also: ['conda:bash', 'conda:coreutils'], unknown: ['libc6', 'zlib'],
  });
  assert.deepEqual(imported('git/noble-updates,now 1:2.43.0-1ubuntu7.3 amd64 [installed]\njq/noble,now 1.7.1-3build1 amd64 [installed,automatic]').found, ['conda:git', 'jq']);
  assert.deepEqual(imported('git\t\t\t\tinstall\ncurl\t\t\t\tinstall').found, ['conda:git', 'conda:curl']);
  assert.deepEqual(imported('git 2.43.0-1\nripgrep 14.1.0-1').found, ['conda:git', 'conda:ripgrep']);
  assert.deepEqual(imported('com.valvesoftware.Steam\norg.mozilla.firefox\norg.kde.unheard').found, ['winget:Valve.Steam', 'winget:Mozilla.Firefox']);
});

test('import reads what mise, asdf, Scoop and Chocolatey write', () => {
  assert.deepEqual(imported('min_version = "2026.1.1"\n[settings]\nexperimental = true\n[tools]\nnode = "24"\n"conda:git" = "latest"\npython = ["3.12", "3.15"]\njq = { version = "1.7" }\n[env]\nrust = "1"').found, ['node@24', 'conda:git', 'python@3.12', 'jq']);
  assert.deepEqual(imported('nodejs 24.1.0\npython 3.12.4').found, ['node@24', 'python@3.12']);
  assert.deepEqual(imported('node       24.24.0  ~/.config/mise/config.toml  24\nconda:git  2.56.1   ~/.config/mise/config.toml  latest').found, ['node@24', 'conda:git']);
  assert.deepEqual(imported('{"node":[{"version":"24.24.0","requested_version":"24","installed":true}]}').found, ['node@24']);
  assert.deepEqual(imported('{"buckets":[],"apps":[{"Name":"git","Version":"2.45.0"},{"Name":"python","Version":"3.12.1"}]}').found, ['conda:git', 'python@3.12']);
  assert.deepEqual(imported('<?xml version="1.0"?>\n<packages>\n<package id="git" version="2.45" />\n<package id="nodejs" version="24.2.0" />\n</packages>').found, ['conda:git', 'node@24']);
});

test('import prefers a package over another one that only ends in the same name', () => {
  assert.deepEqual(imported('coreutils\nyubikey-agent').also, ['conda:coreutils', 'aqua:FiloSottile/yubikey-agent']);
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
});
