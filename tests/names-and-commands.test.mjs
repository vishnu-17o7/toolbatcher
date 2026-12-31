import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SHELLS, checkTools, daysOut, environmentFile, getMise, getTools, projectFile, removeMise, removeTools, updateTools } from '../src/core/commands.js';
import { COMPUTERS, DAY } from '../src/core/list.js';
import { isFromStore, isToolId, plainText, readTool, writeTool } from '../src/core/names.js';
import { LONGEST_NAME, MOST_TOOLS, readLink, writeLink } from '../src/core/share.js';
import { afterName } from '../src/text.js';

// Things that mean something to a shell, or that would make mise use a source nobody checked.
const DANGEROUS = [
  'git;id', 'git&&id', 'git|id', '$(id)', '`id`', '$HOME', '%PATH%', 'git id', 'git\nid', "git'", 'git"', 'git\\id', 'git>out', 'git<in',
  '-g', '--yes', '-y', '@args', 'git*', 'git?', '~root', '#git', 'git!', '{a,b}', '(id)', '[a]', '../../etc', '/etc/passwd', '',
  'npm:left-pad', 'pipx:black', 'cargo:ripgrep', 'github:owner/repo', 'ubi:owner/repo', 'http://a.example', 'core:node',
  'aqua:', 'aqua:owner', 'aqua:owner/', 'aqua:/repo', 'aqua:owner/../repo', 'aqua:owner/repo;id', 'aqua:owner/$(id)', 'aqua:-g/repo', 'aqua:owner/repo[exe=x]', 'aqua:a/b/c/d/e/f/g',
  'conda:', 'conda:-n', 'conda:git;id', 'conda:other::git', 'conda:https://a.example/x', 'manual:docker', 'Conda:git', 'gıt', 'conda:gіt', `conda:${'a'.repeat(101)}`,
  'winget:', 'winget:Git', 'winget:Git.', 'winget:-e.x', 'winget:Git.Git;id', 'winget:Git.Git --override x', "winget:Git.Git'", 'winget:Git.$(id)', `winget:a.${'b'.repeat(40)}`,
  'brew-cask:', 'brew-cask:Firefox', 'brew-cask:-f', 'brew-cask:owner/tap/x', 'brew-cask:fire fox', 'brew-cask:x;id', 'brew:git', 'apt:git',
  'flatpak-user:', 'flatpak-user:gimp', 'flatpak-user:org.gimp.GIMP//beta', 'flatpak-user:-y.x', 'flatpak-user:org.gimp.`id`', 'flatpak:org.gimp.GIMP',
];

test('only plain names of tools are accepted', () => {
  for (const id of ['node', 'conda:git', 'conda:_x86', 'conda:python.app', 'conda:git-lfs', 'aqua:FiloSottile/yubikey-agent', 'aqua:kubernetes-sigs/kustomize/api',
    'winget:Microsoft.VisualStudioCode', 'winget:Notepad++.Notepad++', 'winget:7zip.7zip', 'brew-cask:visual-studio-code', 'brew-cask:1password', 'flatpak-user:org.gimp.GIMP', 'flatpak-user:io.github._0xzer0x.qurancompanion']) assert.ok(isToolId(id), id);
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
  // Of an app everybody gets the newest version, so nobody can ask for another one.
  for (const id of ['winget:Git.Git', 'brew-cask:firefox', 'flatpak-user:org.gimp.GIMP']) {
    assert.deepEqual(readTool(id), { id });
    assert.equal(readTool(`${id}@1`), undefined);
    assert.throws(() => writeTool({ id, version: '1' }));
  }
});

/** An entry of a setup with a tool that is the same on all of these computers. */
const item = (entry, computers = COMPUTERS, more = {}) => ({ entry, tool: { id: entry.id, lines: [], on: { ...Object.fromEntries(computers.map((computer) => [computer, { version: '1' }])), ...more } } });

test('nothing unchecked can be written into a command', () => {
  for (const id of DANGEROUS) {
    assert.throws(() => writeTool({ id }), JSON.stringify(id));
    assert.throws(() => getTools([{ id: 'node' }, { id }]), JSON.stringify(id));
    // The line about apps has no name in it.
    if (!isFromStore(id)) assert.throws(() => checkTools([{ id: 'node' }, { id }]), JSON.stringify(id));
    assert.throws(() => removeTools([{ id: 'node' }, { id }]), JSON.stringify(id));
    assert.throws(() => projectFile([item({ id })]), JSON.stringify(id));
    assert.throws(() => environmentFile([{ tool: {}, entry: { id }, get: {} }], '', 'linux-x64'), JSON.stringify(id));
    if (id) assert.throws(() => getTools([{ id: 'node', version: id }]), JSON.stringify(id));
  }
  assert.throws(() => getMise('linux', { shell: 'bash | sh; id' }));
});

test('every line that is handed out is made of harmless characters', () => {
  const tools = [{ id: 'node', version: '26' }, { id: 'conda:git' }, { id: 'conda:tmux', version: '3.8a_' }, { id: 'conda:x', version: '1.0+local' }, { id: 'winget:Notepad++.Notepad++' }, { id: 'brew-cask:firefox' }, { id: 'flatpak-user:org.gimp.GIMP' }];
  const lines = [getTools(tools), getTools(tools, { hasMise: true }), getTools([{ id: 'aqua:Owner/repo', wait: 1 }], { automatic: true }), checkTools(tools), checkTools(tools, { hasMise: true }), removeTools(tools), updateTools(tools)].flat();
  assert.ok(lines.length > 25);
  // These quotes mean the same in PowerShell, bash, zsh and fish.
  for (const line of lines) assert.match(line.replace(/"bootstrap\.packages\.'([^'"]*)'"$/, '$1'), /^(?:mise|winget|flatpak) [A-Za-z0-9 .,:@_+/-]+$/);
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

test('the last lines ask mise about every tool, in the same way as the lines that install them', () => {
  const [node, git, zoom] = [{ id: 'node', version: '26' }, { id: 'conda:git' }, { id: 'winget:Zoom.Zoom' }];
  assert.deepEqual(checkTools([node, git]), ['mise install --dry-run node@26 conda:git']);
  assert.deepEqual(checkTools([node, zoom, git], { hasMise: true }), ['mise install --minimum-release-age 3d --dry-run node@26 conda:git', 'mise bootstrap packages status']);
  // Without its own wait, mise would look for another version of a tool that somebody got early.
  assert.deepEqual(checkTools([node, { ...git, wait: 0 }, { id: 'python' }]), ['mise install --dry-run node@26 python', 'mise install --minimum-release-age 0d --dry-run conda:git']);
  assert.deepEqual([checkTools([zoom]), checkTools([])], [['mise bootstrap packages status'], []]);
});

test('an app has a line of its own on each system, and the settings are only there for tools', () => {
  const [code, gimp] = [{ id: 'winget:Microsoft.VisualStudioCode' }, { id: 'flatpak-user:org.gimp.GIMP' }];
  assert.deepEqual(getTools([code]), ['mise bootstrap packages use -g --yes winget:Microsoft.VisualStudioCode']);
  assert.deepEqual(getTools([gimp, { id: 'node' }], { hasMise: true }), [
    'flatpak remote-add --user --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo',
    'mise bootstrap packages use -g --yes flatpak-user:org.gimp.GIMP',
    'mise use -g --minimum-release-age 3d node',
  ]);
  assert.equal(getTools([{ id: 'node' }, code])[0], 'mise settings set minimum_release_age 3d');
  assert.deepEqual(removeTools([{ id: 'node' }, code]), ['mise unuse -g --yes node', `mise config unset -g "bootstrap.packages.'winget:Microsoft.VisualStudioCode'"`, 'winget uninstall --exact --id Microsoft.VisualStudioCode']);
  assert.deepEqual(removeTools([gimp]), [`mise config unset -g "bootstrap.packages.'flatpak-user:org.gimp.GIMP'"`, 'flatpak uninstall --user org.gimp.GIMP']);
  // On a Mac mise removes all apps that are in no list any more, after it has asked.
  assert.deepEqual(removeTools([{ id: 'brew-cask:zed' }, { id: 'brew-cask:vlc' }]), [
    `mise config unset -g "bootstrap.packages.'brew-cask:zed'"`, `mise config unset -g "bootstrap.packages.'brew-cask:vlc'"`, 'mise bootstrap packages prune --manager brew-cask --force',
  ]);
});

test('what older versions of winget do not find again is removed by its other name, and installed again to update it', () => {
  const [php, zoom] = [{ id: 'winget:PHP.PHP.8.6', hidden: true }, { id: 'winget:Zoom.Zoom' }];
  assert.deepEqual(removeTools([php, zoom]).slice(2), ['winget uninstall --product-code PHP.PHP.8.6_Microsoft.Winget.Source_8wekyb3d8bbwe', 'winget uninstall --exact --id Zoom.Zoom']);
  const again = 'mise bootstrap packages use -g --yes winget:PHP.PHP.8.6';
  assert.deepEqual(getTools([php]), [again]);
  for (const apps of [[php], [php, zoom]]) assert.deepEqual(updateTools(apps, { hasMise: true }), ['mise bootstrap packages upgrade --yes', again]);
  // Whatever the list says, nothing gets into a line that is no name.
  for (const lines of [removeTools, updateTools]) assert.throws(() => lines([{ id: 'winget:A.B;calc', hidden: true }]));
});

test('what other programs may need by now is updated, and never removed', () => {
  const runtime = { id: 'winget:Microsoft.VCRedist.2015+.x64', stays: true };
  assert.deepEqual(getTools([runtime, { id: 'conda:dust' }], { hasMise: true }), ['mise bootstrap packages use -g --yes winget:Microsoft.VCRedist.2015+.x64', 'mise use -g --minimum-release-age 3d conda:dust']);
  assert.deepEqual(updateTools([runtime], { hasMise: true }), ['mise bootstrap packages upgrade --yes']);
  assert.deepEqual([removeTools([runtime, { id: 'conda:dust' }]), removeTools([runtime])], [['mise unuse -g --yes conda:dust'], []]);
});

test('removing mise is one line that asks first, because some terminals take the next line for the answer', () => {
  assert.deepEqual([removeMise('linux'), removeMise('macos')], [['mise implode --config'], ['mise implode --config']]);
  // Windows deletes no program that is running, and mise stops when it cannot delete itself.
  assert.deepEqual(removeMise('windows'), ['Remove-Item -Recurse -Force -Confirm $HOME\\.local\\bin\\mise*.exe, $HOME\\.config\\mise, $HOME\\.local\\state\\mise, $env:LOCALAPPDATA\\mise, $env:TEMP\\mise']);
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
  const [tool, app] = [{ id: 'node' }, { id: 'winget:Zoom.Zoom' }];
  assert.deepEqual([updateTools([tool]), updateTools([tool], { hasMise: true })], [['mise self-update', 'mise upgrade'], ['mise upgrade']]);
  assert.deepEqual([updateTools([tool, app]), updateTools([app], { hasMise: true })], [['mise self-update', 'mise upgrade', 'mise bootstrap packages upgrade --yes'], ['mise bootstrap packages upgrade --yes']]);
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

test('on Windows the tools can go to a folder of their own, which nobody else may have made or may change', () => {
  const [folder, ...mise] = getMise('windows', { ownFolder: true });
  // The first command ends the line when the folder is there already, and the last ones only run when it is closed to others.
  assert.equal(folder, 'mkdir C:\\mise -ErrorAction Stop; icacls C:\\mise /inheritance:r /grant:r "$env:USERDOMAIN\\${env:USERNAME}:(OI)(CI)F"; if ($?) { setx MISE_DATA_DIR C:\\mise; $env:MISE_DATA_DIR = "C:\\mise" }');
  assert.deepEqual(mise, getMise('windows'));
  // It is only emptied, because the Path still names it.
  assert.deepEqual(removeMise('windows', { ownFolder: true }), ['Remove-Item -Recurse -Force -Confirm $HOME\\.local\\bin\\mise*.exe, $HOME\\.config\\mise, $HOME\\.local\\state\\mise, C:\\mise\\*, $env:TEMP\\mise']);
  for (const system of ['linux', 'macos']) assert.deepEqual([getMise(system, { ownFolder: true }), removeMise(system, { ownFolder: true })], [getMise(system), removeMise(system)]);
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

/** What conda-forge has of a tool under another name: versions for some kinds of computer, and lines of them. */
const twin = (version, computers = COMPUTERS, lines = {}) => {
  const on = (its) => Object.fromEntries(computers.map((computer) => [computer, { version: its }]));
  return { on: on(version), lines: Object.entries(lines).map(([line, its]) => ({ line, on: on(its) })) };
};

test('the file for conda uses the names that conda-forge has', () => {
  const items = [
    { tool: { same: ['nodejs'], twin: twin('27.1.0', COMPUTERS, { 26: '26.15.1' }) }, entry: { id: 'node', version: '26' }, get: {} },
    { tool: { same: ['protobuf'], conda: 'libprotobuf', twin: twin('7.37.1') }, entry: { id: 'protoc' }, get: {} },
    { tool: { same: ['mise:github-cli'] }, entry: { id: 'conda:gh', version: '2.108.0' }, get: {} },
    { tool: {}, entry: { id: 'aqua:FiloSottile/yubikey-agent' }, get: {} },
    // conda-forge has nothing for this computer where mise gets one of its packages from elsewhere.
    { tool: {}, entry: { id: 'conda:wget' }, get: { id: 'winget:JernejSimoncic.Wget' } },
    { tool: { same: ['azure-cli'], twin: twin('2.94.1') }, entry: { id: 'winget:Microsoft.AzureCLI' }, get: { id: 'brew-cask:azure-cli' } },
    { tool: {}, entry: { id: 'winget:Zoom.Zoom' }, get: { id: 'winget:Zoom.Zoom' } },
  ];
  assert.equal(environmentFile(items, 'Zoë’s Web: 101!', 'macos-arm64'), [
    'name: zoe-s-web-101', 'channels:', '  - conda-forge', '  - nodefaults', 'dependencies:',
    '  - nodejs=26', '  - libprotobuf', '  - gh=2.108.0', '  # conda-forge has nothing that works here: aqua:FiloSottile/yubikey-agent',
    '  # conda-forge has nothing that works here: conda:wget', '  - azure-cli', '  # conda-forge has nothing that works here: winget:Zoom.Zoom', '',
  ].join('\n'));
  assert.match(environmentFile(items, '日本', 'macos-arm64'), /^name: tools\n/);
  // Only conda itself finds the command of this one on Macs. On Windows it would not start.
  const java = [{ tool: { skip: { macos: 'path', windows: 'broken' } }, entry: { id: 'conda:openjdk', version: '25' }, get: { id: 'java' } }];
  assert.deepEqual(['macos-x64', 'windows-x64'].map((computer) => environmentFile(java, '', computer).split('\n').at(-2)), ['  - openjdk=25', '  # conda-forge has nothing that works here: conda:openjdk@25']);
});

test('the file for conda never asks for something that conda-forge does not have', () => {
  const unix = COMPUTERS.filter((computer) => computer !== 'windows-x64');
  const node = { same: ['nodejs'], twin: twin('27.0.0', COMPUTERS, { 27: '27.0.0', 26: '26.15.0' }) };
  const line = (tool, id, version, computer = 'windows-x64') => environmentFile([{ tool, entry: { id, version }, get: {} }], '', computer).split('\n').at(-2);
  // conda-forge has no jq for Windows, and not every release of Node.
  assert.deepEqual(['linux-x64', 'windows-x64'].map((computer) => line({ same: ['jq'], twin: twin('1.8.2', unix) }, 'jq', undefined, computer)), ['  - jq', '  # conda-forge has nothing that works here: jq']);
  assert.deepEqual(['26', '26.15.0', '26.15.1', '28', undefined].map((version) => line(node, 'node', version)), [
    '  - nodejs=26', '  - nodejs=26.15.0', '  - nodejs=26  # conda-forge may not have 26.15.1', '  - nodejs  # conda-forge may not have 28', '  - nodejs',
  ]);
  assert.equal(line({ same: ['gone'] }, 'gone'), '  # conda-forge has nothing that works here: gone');
  assert.throws(() => line({ same: ['a b'], twin: twin('1') }, 'a'));
});

test('the project file is for people on every system, whoever makes it', () => {
  // What makes Elixir work on Windows is written down once, and only for Windows.
  const erlang = item({ id: 'conda:erlang', version: '28' }, COMPUTERS.filter((computer) => computer !== 'windows-x64'), { 'windows-x64': { id: 'erlang' } });
  const elixir = item({ id: 'conda:elixir' }, COMPUTERS.filter((computer) => computer !== 'windows-x64'), { 'windows-x64': { id: 'elixir' } });
  elixir.tool.needs = { windows: ['winget:Microsoft.VCRedist.2015+.x64', 'erlang'] };
  const linesFor = (items) => projectFile(items).split('\n').slice(3, -1);
  const others = ['"conda:elixir" = { version = "latest", os = ["linux", "macos"] }', 'elixir = { version = "latest", os = ["windows"] }'];
  const runtime = ['', '# mise gets these only for a whole computer, not for a project:', '#   windows: mise bootstrap packages use -g --yes winget:Microsoft.VCRedist.2015+.x64'];
  assert.deepEqual(linesFor([{ ...erlang, neededBy: 'Elixir' }, elixir]), [...others, 'erlang = { version = "latest", os = ["windows"] }', ...runtime]);
  assert.deepEqual(linesFor([erlang, elixir]), ['"conda:erlang" = { version = "28", os = ["linux", "macos"] }', 'erlang = { version = "28", os = ["windows"] }', ...others, ...runtime]);
  // One tool that this computer cannot have, and one that is in no list.
  assert.deepEqual(linesFor([{ ...item({ id: 'conda:tmux' }, ['linux-x64', 'linux-arm64']), state: 'missing', get: { missing: true } }, { entry: { id: 'left-pad' }, state: 'unknown' }]), ['"conda:tmux" = { version = "latest", os = ["linux"] }']);
});

test('the project file only tells how to get apps, because mise would not accept it otherwise', () => {
  const on = (id, version) => ({ 'windows-x64': { id: `winget:${id}`, version }, ...Object.fromEntries(['macos-arm64', 'macos-x64'].map((computer) => [computer, { id: `brew-cask:${id.split('.')[1].toLowerCase()}`, version }])) });
  const text = projectFile([
    { entry: { id: 'winget:Zoom.Zoom' }, tool: { id: 'winget:Zoom.Zoom', lines: [], on: on('Zoom.Zoom', '7') } }, item({ id: 'node' }),
    item({ id: 'conda:wget' }, COMPUTERS.filter((computer) => computer !== 'windows-x64'), { 'windows-x64': { id: 'winget:JernejSimoncic.Wget' } }),
  ]);
  assert.equal(text, `min_version = "2026.11.10"

[tools]
node = "latest"
"conda:wget" = { version = "latest", os = ["linux", "macos"] }

# mise gets these only for a whole computer, not for a project:
#   macos: mise bootstrap packages use -g --yes brew-cask:zoom
#   windows: mise bootstrap packages use -g --yes winget:JernejSimoncic.Wget
#   windows: mise bootstrap packages use -g --yes winget:Zoom.Zoom
`);
});

test('a link gives back the setup it was made from', () => {
  const setup = { name: "Web 101 – Maria's (group B)", tools: [{ id: 'node', version: '26.15.1' }, { id: 'conda:git' }, { id: 'winget:Notepad++.Notepad++' }, { id: 'conda:x', version: '1.0+local' }] };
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

test('what a tool is does not say its name a second time', () => {
  const says = (name, about, between) => name + afterName({ name, about }, between);
  assert.equal(says('Git', 'Version control'), 'Git Version control');
  assert.equal(says('Git', 'Version control', ': '), 'Git: Version control');
  assert.equal(says('Go', 'Go compiler and tools', ': '), 'Go compiler and tools');
  assert.equal(says('Erlang', 'Erlang/OTP'), 'Erlang/OTP');
  assert.equal(says('Perl', 'Perl'), 'Perl');
  assert.equal(says('R', 'Runs statistics'), 'R Runs statistics');
});

test('text from other people is shown as one plain line', () => {
  assert.equal(plainText('Web\u202E 101\u0000\n\u200Bnow', 60), 'Web 101 now');
  assert.equal(plainText(undefined, 60), '');
  assert.equal(plainText('one two three four', 16), 'one two three…');
  assert.equal(plainText('abcdefghijklmnop qr', 10), 'abcdefghi…');
});
