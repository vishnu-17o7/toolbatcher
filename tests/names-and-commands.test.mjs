import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SHELLS, daysOut, environmentFile, getMise, getTools, projectFile, removeTools, updateTools } from '../src/core/commands.js';
import { COMPUTERS, DAY } from '../src/core/list.js';
import { isToolId, plainText, readTool, writeTool } from '../src/core/names.js';
import { LONGEST_NAME, MOST_TOOLS, readLink, writeLink } from '../src/core/share.js';

// Things that mean something to a shell, or that would make mise use a source nobody checked.
const DANGEROUS = [
  'git;id', 'git&&id', 'git|id', '$(id)', '`id`', '$HOME', '%PATH%', 'git id', 'git\nid', "git'", 'git"', 'git\\id', 'git>out', 'git<in',
  '-g', '--yes', '-y', '@args', 'git*', 'git?', '~root', '#git', 'git!', '{a,b}', '(id)', '[a]', '../../etc', '/etc/passwd', '',
  'npm:left-pad', 'pipx:black', 'cargo:ripgrep', 'github:owner/repo', 'ubi:owner/repo', 'http://a.example', 'core:node',
  'aqua:', 'aqua:owner', 'aqua:owner/', 'aqua:/repo', 'aqua:owner/../repo', 'aqua:owner/repo;id', 'aqua:owner/$(id)', 'aqua:-g/repo', 'aqua:owner/repo[exe=x]', 'aqua:a/b/c/d/e/f/g',
  'conda:', 'conda:-n', 'conda:git;id', 'conda:other::git', 'conda:https://a.example/x', 'manual:', 'Conda:git', 'gıt', 'conda:gіt', `conda:${'a'.repeat(101)}`,
];

test('only plain names of tools are accepted', () => {
  for (const id of ['node', 'conda:git', 'conda:_x86', 'conda:python.app', 'conda:git-lfs', 'aqua:FiloSottile/yubikey-agent', 'aqua:kubernetes-sigs/kustomize/api', 'manual:docker']) assert.ok(isToolId(id), id);
  for (const id of [...DANGEROUS, undefined, null, 3, ['node'], {}]) assert.ok(!isToolId(id), JSON.stringify(id));
});

test('only plain versions are accepted', () => {
  assert.deepEqual(readTool('node@22'), { id: 'node', version: '22' });
  assert.deepEqual(readTool('conda:git@2.56.1'), { id: 'conda:git', version: '2.56.1' });
  assert.deepEqual(readTool('conda:tmux@3.8a_'), { id: 'conda:tmux', version: '3.8a_' });
  assert.deepEqual(readTool('node@latest'), { id: 'node' });
  for (const version of ['', ';id', '1;id', '$(id)', '1 2', '-1', '1!2', 'prefix:1', 'path:/tmp', 'ref:main', '1@2', '>1', '1,2', '1\n2', '9'.repeat(51)]) {
    assert.equal(readTool(`node@${version}`), undefined, JSON.stringify(version));
  }
  assert.equal(readTool('manual:docker@1'), undefined);
});

/** An entry of a setup with a tool that is the same on all of these computers. */
const item = (entry, computers = COMPUTERS, more = {}) => ({ entry, tool: { id: entry.id, lines: [], on: { ...Object.fromEntries(computers.map((computer) => [computer, { version: '1' }])), ...more } } });

test('nothing unchecked can be written into a command', () => {
  for (const id of DANGEROUS) {
    assert.throws(() => writeTool({ id }), JSON.stringify(id));
    if (id.startsWith('manual:')) continue; // left out of every command anyway
    assert.throws(() => getTools([{ id: 'node' }, { id }]), JSON.stringify(id));
    assert.throws(() => projectFile([item({ id })]), JSON.stringify(id));
    if (id) assert.throws(() => getTools([{ id: 'node', version: id }]), JSON.stringify(id));
  }
  assert.throws(() => getMise('linux', { shell: 'bash | sh; id' }));
});

test('every line that is handed out is made of harmless characters', () => {
  const tools = [{ id: 'node', version: '26' }, { id: 'conda:git' }, { id: 'conda:tmux', version: '3.8a_' }, { id: 'conda:x', version: '1.0+local' }];
  const lines = [getTools(tools), getTools(tools, { hasMise: true }), getTools([{ id: 'aqua:Owner/repo', wait: 1 }], { automatic: true }), removeTools(tools), updateTools()].flat();
  for (const line of lines) assert.match(line, /^mise [A-Za-z0-9 .,:@_+/-]+$/);
});

test('one line per tool, after the two settings', () => {
  const tools = [{ id: 'node', version: '26' }, { id: 'conda:git' }];
  assert.deepEqual(getTools(tools), [
    'mise settings set minimum_release_age 3d',
    'mise settings set enable_backends core,aqua,conda',
    'mise use -g node@26',
    'mise use -g conda:git',
  ]);
  assert.deepEqual(removeTools(tools), ['mise unuse -g --yes node conda:git']);
  assert.deepEqual([getTools([]), removeTools([])], [[], []]);
});

test('a tool that somebody wants early has a wait of its own, and only that one', () => {
  assert.deepEqual(getTools([{ id: 'node' }, { id: 'conda:git', wait: 0 }]).slice(2), ['mise use -g node', 'mise use -g --minimum-release-age 0d conda:git']);
  // A release of the day before yesterday is at least one whole day old, whatever the time was.
  const today = 20816 * DAY;
  assert.deepEqual([0, 1, 2, 3, 4, 90].map((days) => daysOut(20816 - days, today + DAY / 2)), [0, 0, 1, 2, 3, 3]);
  assert.equal(daysOut(20817, today), 0);
});

test('automatic updates are three more settings, for mise itself and for the tools', () => {
  const lines = getTools([{ id: 'node' }], { automatic: true });
  assert.deepEqual(lines.slice(2), ['mise settings set self_update.auto true', 'mise settings set tool_update.self_update_first true', 'mise settings set tool_update.global_auto true', 'mise use -g node']);
  assert.deepEqual([updateTools(), updateTools({ hasMise: true })], [['mise self-update', 'mise upgrade'], ['mise upgrade']]);
});

test('people who already use mise keep their settings', () => {
  assert.deepEqual(getTools([{ id: 'conda:git' }], { hasMise: true, automatic: true }), ['mise use -g --minimum-release-age 3d conda:git']);
  assert.deepEqual(getTools([{ id: 'conda:git', wait: 0 }], { hasMise: true }), ['mise use -g --minimum-release-age 0d conda:git']);
});

test('mise comes from its own site, for the shell that was asked for, and waits as well', () => {
  assert.deepEqual(getMise('linux'), ['curl -fsSL https://mise.run/bash | MISE_MINIMUM_RELEASE_AGE=3d sh']);
  assert.deepEqual(getMise('macos', { isArm: true }), ['curl -fsSL https://mise.run/zsh | MISE_MINIMUM_RELEASE_AGE=3d sh']);
  for (const system of ['linux', 'macos']) for (const shell of SHELLS[system]) assert.match(getMise(system, { shell })[0], /^curl -fsSL https:\/\/mise\.run\/[a-z]+ \| MISE_MINIMUM_RELEASE_AGE=3d sh$/);
  assert.deepEqual(getMise('windows'), ['$env:MISE_INSTALL_SHIMS_PATH = "1"; $env:MISE_MINIMUM_RELEASE_AGE = "3d"; irm https://mise.run/powershell | iex']);
  assert.match(getMise('windows', { isArm: true })[0], /^\$env:MISE_INSTALL_ARCH = "x64"; /);
});

test('the project file lists the tools and no settings', () => {
  assert.equal(projectFile([item({ id: 'node', version: '26' }), item({ id: 'conda:git' })]), 'min_version = "2026.11.10"\n\n[tools]\nnode = "26"\n"conda:git" = "latest"\n');
});

test('the project file says where a tool does not exist or has another name', () => {
  const tools = [
    item({ id: 'conda:htop' }, ['linux-x64', 'macos-arm64', 'linux-arm64', 'macos-x64']), item({ id: 'conda:gdb', version: '1' }, ['linux-x64']),
    item({ id: 'conda:helix' }, ['linux-x64', 'macos-arm64', 'linux-arm64'], { 'windows-x64': { id: 'helix' }, 'macos-x64': { id: 'aqua:helix-editor/helix' } }),
  ];
  assert.deepEqual(projectFile(tools).split('\n').slice(3), [
    '"conda:htop" = { version = "latest", os = ["linux", "macos"] }', '"conda:gdb" = { version = "1", os = ["linux/x64"] }',
    '"conda:helix" = { version = "latest", os = ["linux", "macos/arm64"] }', 'helix = { version = "latest", os = ["windows"] }', '"aqua:helix-editor/helix" = { version = "latest", os = ["macos/x64"] }', '',
  ]);
});

test('the file for conda uses the names that conda-forge has', () => {
  const items = [
    { tool: { same: ['nodejs'] }, entry: { id: 'node', version: '26' } },
    { tool: { same: ['protobuf'], conda: 'libprotobuf' }, entry: { id: 'protoc' } },
    { tool: { same: ['mise:github-cli'] }, entry: { id: 'conda:gh', version: '2.108.0' } },
    { tool: {}, entry: { id: 'aqua:FiloSottile/yubikey-agent' } },
  ];
  assert.equal(environmentFile(items, 'Zoë’s Web: 101!'), [
    'name: zoe-s-web-101', 'channels:', '  - conda-forge', '  - nodefaults', 'dependencies:',
    '  - nodejs=26', '  - libprotobuf', '  - gh=2.108.0', '  # aqua:FiloSottile/yubikey-agent is not on conda-forge', '',
  ].join('\n'));
  assert.match(environmentFile(items, '日本'), /^name: tools\n/);
  assert.throws(() => environmentFile([{ tool: {}, entry: { id: 'conda:git\n  - evil' } }], ''));
});

test('a link gives back the setup it was made from', () => {
  const setup = { name: "Web 101 – Maria's (group B)", tools: [{ id: 'node', version: '26.15.1' }, { id: 'conda:git' }, { id: 'manual:docker' }, { id: 'conda:x', version: '1.0+local' }] };
  const link = writeLink(setup);
  assert.match(link, /^#[A-Za-z0-9.,:@_+=&%-]+$/);
  assert.deepEqual(readLink(link), { ...setup, refused: 0 });
  // Some chat programs write every special character as a code.
  assert.deepEqual(readLink(`#${encodeURI(link.slice(1)).replaceAll('%25', '%').replaceAll(':', '%3A').replaceAll('@', '%40').replaceAll(',', '%2C')}`), { ...setup, refused: 0 });
  assert.equal(writeLink({ name: 'Nothing', tools: [] }), '');
});

test('a link from a stranger cannot do more than name tools', () => {
  const link = `#tools=${encodeURIComponent(['conda:git', ...DANGEROUS.filter((id) => id && !id.includes(',')), 'conda:git@1', 'node@$(id)'].join(','))}`;
  const { tools, refused } = readLink(link);
  assert.deepEqual(tools, [{ id: 'conda:git' }]);
  assert.ok(refused >= DANGEROUS.length - 3);
  assert.deepEqual(readLink('#__proto__=1&constructor=2'), { tools: [], name: '', refused: 0 });
  assert.deepEqual(readLink('#tools=%E0%A4%A&name=%'), { tools: [], name: '%', refused: 1 });
});

test('a link has room for a limited number of tools and a short name', () => {
  const many = Array.from({ length: MOST_TOOLS + 20 }, (_, i) => ({ id: `conda:tool-${i}` }));
  assert.equal(readLink(writeLink({ tools: many, name: '' })).tools.length, MOST_TOOLS);
  assert.equal(readLink(`#tools=${many.map(({ id }) => id).join(',')}`).refused, 20);
  assert.ok([...readLink(`#tools=node&name=${'x'.repeat(500)}`).name].length <= LONGEST_NAME);
});

test('text from other people is shown as one plain line', () => {
  assert.equal(plainText('Web\u202E 101\u0000\n\u200Bnow', 60), 'Web 101 now');
  assert.equal(plainText(undefined, 60), '');
  assert.equal(plainText('one two three four', 16), 'one two three…');
  assert.equal(plainText('abcdefghijklmnop qr', 10), 'abcdefghi…');
});
