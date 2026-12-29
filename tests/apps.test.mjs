import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { describeApps, keysOf, pairUp, siteOf } from '../jobs/lib/apps.mjs';
import { describeCask, statementsOf } from '../jobs/lib/casks.mjs';
import { describeFlathub } from '../jobs/lib/flathub.mjs';
import { openRepository } from '../jobs/lib/repository.mjs';
import { Manifests, describeWinget, markHidden } from '../jobs/lib/winget.mjs';
import { packRow, readApp } from '../src/core/list.js';

test('a repository is read without checking it out', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'repository-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...args], { cwd: folder });
  try {
    git('init', '--quiet');
    const texts = { 'Casks/a.rb': 'one\n', 'Casks/b.rb': 'zwei ü\n\nno line break at the end', 'Casks/empty.rb': '', 'other.txt': 'not asked for' };
    git('config', 'uploadpack.allowFilter', 'true');
    execFileSync('mkdir', ['Casks'], { cwd: folder });
    for (const [name, text] of Object.entries(texts)) await writeFile(path.join(folder, name), text);
    git('add', '.');
    git('commit', '--quiet', '--message', 'x');
    const repository = await openRepository(`file://${folder}`, path.join(folder, 'copy'));
    const files = new Map();
    await repository.list('Casks', (id, name) => files.set(name, id));
    const read = await repository.read([...files.values()]);
    assert.deepEqual([...files].map(([name, id]) => [name, read.get(id)]), Object.entries(texts).slice(0, 3));
    await assert.rejects(repository.read(['0'.repeat(40)]));
    await assert.rejects(openRepository(`file://${folder}/nothing`, path.join(folder, 'other')), /git clone failed/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('the newest version of each package on winget counts, without its translations', () => {
  const manifests = new Manifests();
  for (const place of [
    'm/Mozilla/Firefox/144.0/Mozilla.Firefox.installer.yaml', 'm/Mozilla/Firefox/144.0/Mozilla.Firefox.locale.en-US.yaml', 'm/Mozilla/Firefox/146.0.1/Mozilla.Firefox.locale.en-US.yaml',
    'm/Mozilla/Firefox/146.0.1/Mozilla.Firefox.locale.de-DE.yaml', 'm/Mozilla/Firefox/146.0.1/Mozilla.Firefox.installer.yaml', 'm/Mozilla/Firefox/146.0.1/Mozilla.Firefox.yaml', 'm/Mozilla/Firefox/99.0/Mozilla.Firefox.installer.yaml',
    ...['de', 'pt-BR', 'ca-valencia', 'ESR', 'DeveloperEdition'].flatMap((last) => ['installer', 'locale.en-US'].map((kind) => `m/Mozilla/Firefox/${last}/146.0/Mozilla.Firefox.${last}.${kind}.yaml`)),
    'g/Git/Git/2.55/Git.Git.installer.yaml', 'x/Xu/ui/1.0/Xu.ui.installer.yaml', 'x/Xu/ui/1.0/Xu.ui.locale.en-US.yaml', 'README.md',
  ]) manifests.see(place, `manifests/${place}`);
  assert.deepEqual(manifests.chosen().map(({ id, version, texts }) => [id, version, texts.length]), [
    ['Mozilla.Firefox', '146.0.1', 2], ['Mozilla.Firefox.ESR', '146.0', 1], ['Mozilla.Firefox.DeveloperEdition', '146.0', 1], ['Xu.ui', '1.0', 1],
  ]);
});

test('a winget package is described in English, with its version as it is written', () => {
  const installer = 'InstallerType: zip\nNestedInstallerType: portable\nCommands:\n- fio\nReleaseDate: 2026-12-01\nInstallers:\n- Architecture: x64\n  InstallerUrl: https://github.com/axboe/fio/releases/download/fio-3.10/fio.zip\n- Architecture: arm64\n  InstallerUrl: https://example.com/arm.zip\n';
  const text = (language, more) => `PackageLocale: ${language}\n${more}`;
  const usual = text('de-DE', 'ManifestType: defaultLocale\nPackageName: Fio für Windows\nPublisher: Jens Axboe\nMoniker: fio\nPackageUrl: https://github.com/axboe/fio\nShortDescription: Misst Festplatten\n');
  const fio = describeWinget({ id: 'JensAxboe.Fio', version: '3.10' }, installer, [text('fr-FR', 'ShortDescription: Teste des disques'), usual, text('en-US', 'ShortDescription: "Tests disks: fast"')]);
  assert.deepEqual([fio.id, fio.name, fio.about, fio.version, fio.on, fio.isPortable], ['winget:JensAxboe.Fio', 'Fio für Windows', 'Tests disks: fast', '3.10', { 'windows-x64': { id: 'winget:JensAxboe.Fio', version: '3.10', day: 20788 } }, true]);
  assert.deepEqual([fio.words, fio.sites.slice(0, 1), fio.publisher], [['fio', 'fio'], ['https://github.com/axboe/fio'], 'Jens Axboe']);
  assert.equal(describeWinget({ id: 'A.B', version: '1' }, 'Installers:\n- Architecture: arm64\n', [usual]), undefined);
  assert.equal(describeWinget({ id: 'A.B', version: '1' }, 'Architecture: x86\nInstallerType: exe\nInstallers:\n- InstallerUrl: https://example.com\n', [usual]).isPortable, false);
});

test('programs without an installer that share a name are marked, because older versions of winget do not find them again', () => {
  const [zip, exe] = ['InstallerType: zip\nNestedInstallerType: portable', 'InstallerType: exe'];
  const is = (id, name, publisher, kind = zip, more = '') => describeWinget({ id, version: '1' }, `${kind}\nInstallers:\n- Architecture: x64\n${more}`, [`PackageLocale: en-US\nPackageName: ${name}\nPublisher: ${publisher}\n`]);
  const packages = [
    is('PHP.PHP.8.5', 'PHP 8.5', 'PHP Group'), is('PHP.PHP.8.6', 'PHP 8.6', 'PHP Group'), is('PHP.PHP.NTS.8.6', 'PHP 8.6 - Non-thread safe', 'PHP Group'), is('Other.PHP', 'PHP', 'Somebody else'),
    is('A.One', 'One', 'A', exe), is('A.One.Beta', 'One (Beta)', 'A', exe),
    // Which of these a computer gets is up to winget.
    is('B.Two', 'Two', 'B', zip, '- Architecture: x64\n  InstallerType: exe\n'), is('B.Two.Nightly', 'Two [Nightly]', 'B', zip, '- Architecture: arm64\n  InstallerType: exe\n'),
  ];
  assert.deepEqual(markHidden(packages).filter(({ on }) => on['windows-x64'].hidden).map(({ id }) => id), ['winget:PHP.PHP.8.5', 'winget:PHP.PHP.8.6', 'winget:B.Two.Nightly']);
});

const TODAY = Date.UTC(2026, 11, 29);
const cask = (body, token = 'example') => describeCask(token, `cask "${token}" do\n${body}\nend\n`, TODAY);
const USUAL = '  version "1.2.3,456"\n  url "https://example.com/#{version.csv.first}/Example.zip",\n      verified: "example.com/"\n  name "Example"\n  desc "Shows something"\n  homepage "https://example.org/"';

test('a Mac app is read from its program without running it', () => {
  const one = cask(`${USUAL}\n\n  app "Example.app"\n\n  zap trash: "~/Library/Example"`);
  assert.deepEqual([one.id, one.name, one.about, one.on, one.isPortable], ['brew-cask:example', 'Example', 'Shows something',
    { 'macos-arm64': { id: 'brew-cask:example', version: '1.2.3' }, 'macos-x64': { id: 'brew-cask:example', version: '1.2.3' } }, false]);
  assert.deepEqual(one.sites, ['https://example.com/#{version.csv.first}/Example.zip', 'https://example.org/']);
  assert.equal(cask(`${USUAL}\n  binary "example"`).isPortable, true);
  assert.equal(cask(USUAL), undefined);
  assert.equal(describeCask('Not Allowed', USUAL), undefined);
  const versionOf = (version) => cask(`  version "${version}"\n  app "Example.app"`).version;
  assert.deepEqual(['4.0.1-53be01da', '4.0.1-beta2', '2026.1-20261224'].map(versionOf), ['4.0.1', '4.0.1-beta2', '2026.1-20261224']);
});

test('a Mac app can differ between the two kinds of chips', () => {
  const both = cask('  on_arm do\n    version "5.3"\n  end\n  on_intel do\n    version "4.5"\n  end\n  name "Example"\n  app "Example.app"');
  assert.deepEqual(Object.values(both.on).map(({ version }) => version), ['5.3', '4.5']);
  const chips = (body) => Object.keys(cask(`${USUAL}\n${body}\n  app "Example.app"`)?.on ?? {}).join(' ');
  assert.equal(chips('  depends_on arch: :arm64'), 'macos-arm64');
  assert.equal(chips('  depends_on arch: [:x86_64, :arm64]'), 'macos-arm64 macos-x64');
  assert.equal(chips('  depends_on formula: "python"'), 'macos-arm64');
  assert.equal(chips('  on_intel do\n    disable! date: "2025-09-01", because: :discontinued\n  end'), 'macos-arm64');
  // For some it is written down long before that nobody will look after them any more.
  assert.equal(chips('  deprecate! date: "2027-07-01", because: :unmaintained'), 'macos-arm64 macos-x64');
  assert.equal(chips('  deprecate! date: "2026-12-29", because: :unmaintained'), '');
  assert.equal(chips('  disable! date: "2027-07-01", because: :unmaintained'), '');
});

test('a Mac app that mise could not install is left out', () => {
  for (const part of ['  qlplugin "x.qlgenerator"', '  service "x.workflow"', '  postflight do\n    system "true"\n  end', '  postflight_steps do\n    mkdir_p "x"\n  end', '  installer manual: "Setup.app"', '  pkg "x.pkg"']) assert.equal(cask(`${USUAL}\n  app "Example.app"\n${part}`), undefined, part);
  for (const part of ['  pkg "x.pkg"\n\n  uninstall pkgutil: "org.example"', '  postflight_steps do\n    symlink "a", "b"\n  end', '  caveats do\n    service "not one of its parts"\n  end', '  on_linux do\n    service "x"\n  end', '  # service "x"']) assert.ok(cask(`${USUAL}\n  app "Example.app"\n${part}`), part);
  const names = (text) => [...statementsOf(`cask "x" do\n${text}\nend`)].map(({ name }) => name);
  assert.deepEqual(names('  livecheck do\n    url :url\n  end\n  caveats <<~EOS\n    version "9"\n  EOS\n  version "1"\n  zap trash: [\n    "a",\n  ]'), ['livecheck', 'caveats', 'version', 'zap']);
});

const FLATHUB = `<?xml version="1.0"?><components version="0.8" origin="flatpak">
<component type="desktop-application"><id>org.gimp.GIMP</id><name>GNU Image &amp; more</name><name xml:lang="de">GNU-Bild</name><summary>Create images</summary><summary xml:lang="de">Bilder</summary>
<developer id="org.gimp"><name>The GIMP team</name></developer><url type="homepage">https://www.gimp.org/</url><screenshots><screenshot><caption>x</caption></screenshot></screenshots>
<releases><release type="stable" version="3.2.6" timestamp="1796083200"/><release version="3.0" timestamp="1"/></releases><bundle type="flatpak" runtime="x">app/org.gimp.GIMP/x86_64/stable</bundle></component>
<component type="desktop-application"><id>org.x.Beta</id><name>Beta</name><bundle type="flatpak">app/org.x.Beta/x86_64/beta</bundle></component>
<component type="runtime"><id>org.x.Runtime</id><name>Runtime</name><bundle type="flatpak">runtime/org.x.Runtime/x86_64/stable</bundle></component>
<component type="desktop"><id>evil</id><name>Evil</name><bundle type="flatpak">app/org.x;id/x86_64/stable</bundle></component>
</components>`;

test('the list of Flathub is read, without translations and test versions', () => {
  const [gimp, ...more] = describeFlathub(FLATHUB, 'linux-x64');
  assert.deepEqual(more, []);
  assert.deepEqual([gimp.id, gimp.name, gimp.names, gimp.publisher, gimp.about, gimp.sites], ['flatpak-user:org.gimp.GIMP', 'GNU Image & more', ['GNU Image & more', 'GIMP'], 'The GIMP team', 'Create images', ['https://www.gimp.org/']]);
  assert.deepEqual(gimp.on, { 'linux-x64': { id: 'flatpak-user:org.gimp.GIMP', version: '3.2.6', day: 20788 } });
});

test('an address says who it belongs to', () => {
  for (const [address, site] of [['https://www.zed.dev/download', 'zed.dev'], ['https://github.com/Zed-Industries/zed/releases/x', 'github.com/zed-industries/zed'], ['https://github.com/somebody', undefined], ['https://download.example.co.uk/x', 'example.co.uk'],
    ['https://a.itch.io/b', 'a.itch.io'], ['https://someone.github.io/tool/x', 'someone.github.io/tool'], ['https://sourceforge.net/projects/keepass/files', 'keepass.sourceforge.net'], ['https://keepass.sourceforge.io', 'keepass.sourceforge.net'], ['#{url}', undefined]]) assert.equal(siteOf(address), site, address);
});

const COMPUTERS_OF = { winget: ['windows-x64'], 'brew-cask': ['macos-arm64', 'macos-x64'], 'flatpak-user': ['linux-x64'] };
/** A package as the readers describe it. */
const made = (id, name, site, version = '1.0', more = {}) => ({
  id, name, names: [name], publisher: '', about: '', version, words: [], sites: [`https://${site}`], isPortable: false,
  on: Object.fromEntries(COMPUTERS_OF[id.split(':')[0]].map((computer) => [computer, { id, version }])), ...more,
});

test('names are compared without what people write in different ways', () => {
  const { full, short } = keysOf({ names: ['Microsoft Visual Studio Code (User)'], publisher: 'Microsoft Corporation' });
  assert.ok(full.has('visualstudiocode') && full.has('microsoftvisualstudiocode'));
  assert.ok(keysOf({ names: ['GitHub Desktop'], publisher: 'GitHub, Inc.' }).short.has('github') && !short.has('code'));
  assert.deepEqual([...keysOf({ names: ['Notepad++ 8.9.1 (64-bit x64)'] }).full], ['notepadplusplus']);
});

test('the same app is found on both systems, and another one of the same company or name is not', () => {
  const mac = [
    made('brew-cask:visual-studio-code', 'Microsoft Visual Studio Code', 'code.visualstudio.com'), made('brew-cask:scratch', 'Scratch', 'scratch.mit.edu', '3.30.5'), made('brew-cask:reflect', 'Reflect Notes', 'reflect.app'),
    made('brew-cask:parallels', 'Parallels Desktop', 'parallels.com'), made('brew-cask:signal', 'Signal', 'signal.org', '8.1'),
  ];
  const windows = [
    made('winget:Microsoft.VisualStudioCode', 'Microsoft Visual Studio Code', 'code.visualstudio.com', '1.0', { publisher: 'Microsoft Corporation' }), made('winget:Microsoft.VisualStudioCode.Insiders', 'Microsoft Visual Studio Code Insiders', 'code.visualstudio.com'),
    made('winget:MITMediaLab.Scratch.2', 'Scratch 2', 'scratch.mit.edu', '2.0'), made('winget:MITMediaLab.Scratch.3', 'Scratch 3', 'scratch.mit.edu', '3.29.1'), made('winget:Macrium.Reflect', 'Reflect Notes', 'macrium.com'),
    made('winget:Parallels.Client', 'Parallels Client', 'parallels.com'), made('winget:OpenWhisperSystems.Signal.Beta', 'Signal', 'signal.org', '8.2'), made('winget:OpenWhisperSystems.Signal', 'Signal', 'signal.org', '8.0'),
  ];
  assert.deepEqual(Object.fromEntries([...pairUp(mac, windows)].map(([one, other]) => [one.id.split(':')[1], other.id.split(':')[1]])), {
    'visual-studio-code': 'Microsoft.VisualStudioCode', 'scratch': 'MITMediaLab.Scratch.3', 'signal': 'OpenWhisperSystems.Signal',
  });
});

test('each app is one entry, and what somebody wrote down counts first', () => {
  const tool = (id, name, repository, on, words = []) => ({ repository, tool: { id, name, kind: 'tool', words, on: { ...on } } });
  const everywhereElse = Object.fromEntries(['linux-x64', 'macos-arm64', 'linux-arm64', 'macos-x64'].map((computer) => [computer, { version: '3.41' }]));
  const programs = [tool('conda:fio', 'fio', 'axboe/fio', everywhereElse), tool('conda:old', 'old', 'a/old', { 'linux-x64': { version: '9.0' } }), tool('conda:rg', 'ripgrep', 'burntsushi/ripgrep', { ...everywhereElse, 'windows-x64': { version: '16' } })];
  const { known, apps, filled } = describeApps([
    made('winget:Zoom.Zoom', 'Zoom Workplace', 'zoom.us', '7.1', { words: ['zoom', 'meeting'] }), made('brew-cask:zoom', 'Zoom', 'zoom.us', '7.3', { about: 'Video\u202E communication' }), made('winget:Zoom.Zoom.EXE', 'Zoom', 'zoom.us'),
    made('winget:Axboe.Fio', 'fio', 'github.com/axboe/fio', '3.41'), made('winget:A.Old', 'old', 'github.com/a/old', '2.0'), made('winget:BurntSushi.ripgrep.MSVC', 'RipGrep MSVC', 'github.com/BurntSushi/ripgrep', '16', { isPortable: true, words: ['ripgrep'] }),
    made('winget:VideoLAN.VLC', 'VLC media player', 'videolan.org', '3.0'), made('brew-cask:vlc', 'VLC', 'videolan.org', '3.0', { about: 'Multimedia player', names: ['VLC', 'VLC media player'] }), made('flatpak-user:org.videolan.VLC', 'VLC', 'videolan.org', '3.0'),
    made('winget:OpenJS.NodeJS.24', 'Node.js', 'nodejs.org'), made('winget:GIMP.GIMP.3', 'GIMP', 'gimp.org', '3.2'),
  ], [
    { id: 'winget:Zoom.Zoom', cask: 'zoom', from: ['Zoom.Zoom.EXE'] }, { id: 'node', from: ['OpenJS.NodeJS'] }, { id: 'conda:wget', winget: 'Not.There' },
  ], programs);
  assert.deepEqual([...known], [['winget:Zoom.Zoom', { name: 'Zoom Workplace', about: 'Video communication', kind: 'app', words: ['meeting'], on: { 'windows-x64': { id: 'winget:Zoom.Zoom', version: '7.1' }, 'macos-arm64': { id: 'brew-cask:zoom', version: '7.3' }, 'macos-x64': { id: 'brew-cask:zoom', version: '7.3' } } }]]);
  assert.deepEqual(filled.map(({ id, on }) => [id, on['windows-x64'].id]), [['conda:fio', 'winget:Axboe.Fio']]);
  assert.deepEqual(programs[2].tool.words, ['burntsushi.ripgrep.msvc']);
  assert.deepEqual(apps.map(({ name, on }) => [name, ...new Set(Object.values(on).map(({ id }) => id))]), [
    ['old', 'winget:A.Old'], ['VLC media player', 'winget:VideoLAN.VLC', 'brew-cask:vlc', 'flatpak-user:org.videolan.VLC'], ['GIMP', 'winget:GIMP.GIMP.3'],
  ]);
  const vlc = readApp(JSON.parse(JSON.stringify(packRow(apps[1]))));
  assert.deepEqual([vlc.id, vlc.kind, vlc.about, vlc.on['macos-x64'].id, vlc.shared], ['winget:VideoLAN.VLC', 'app', 'Multimedia player', 'brew-cask:vlc', undefined]);
});

test('winget can have a package for each line of versions', () => {
  const packages = [['PHP.PHP.8.9', '8.9.4'], ['PHP.PHP.8.10', '8.10.0'], ['PHP.PHP.NTS.8.10', '8.10.0'], ['PHP.PHPUnit', '12.0']].map(([id, version]) => made(`winget:${id}`, 'PHP', 'php.net', version));
  const { known, apps } = describeApps(packages, [{ id: 'conda:php', winget: 'PHP.PHP.*', from: ['PHP.PHP'] }, { id: 'conda:nim', winget: 'nim.*' }], []);
  const php = known.get('conda:php');
  assert.deepEqual([known.size, php.on], [1, { 'windows-x64': { id: 'winget:PHP.PHP.8.10', version: '8.10.0' } }]);
  assert.deepEqual(php.lines, [
    { line: '8.10', on: { 'windows-x64': { id: 'winget:PHP.PHP.8.10', version: '8.10.0' } } }, { line: '8.9', on: { 'windows-x64': { id: 'winget:PHP.PHP.8.9', version: '8.9.4' } } },
  ]);
  assert.deepEqual(apps.map(({ on }) => on['windows-x64'].id), ['winget:PHP.PHP.NTS.8.10', 'winget:PHP.PHPUnit']);
});

test('while Flathub is out of reach, only the names that somebody wrote down are used for Linux', () => {
  const written = [{ id: 'winget:GIMP.GIMP.3', name: 'GIMP', flatpak: 'org.gimp.GIMP' }];
  const windows = made('winget:GIMP.GIMP.3', 'GIMP', 'gimp.org');
  assert.deepEqual(describeApps([windows], written, []).known.get('winget:GIMP.GIMP.3').on['linux-x64'], { id: 'flatpak-user:org.gimp.GIMP', version: undefined });
  assert.equal(describeApps([windows, made('flatpak-user:org.x.Other', 'Other', 'x.org')], written, []).known.get('winget:GIMP.GIMP.3').on['linux-x64'], undefined);
});
