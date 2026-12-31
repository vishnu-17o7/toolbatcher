// A package list with a handful of made-up entries, so the tests never depend on today's versions.

import { COMPUTERS, DAY, FORMAT, packPopular, packRow } from '../../src/core/list.js';

const TODAY = Math.floor(Date.now() / DAY);
const every = (version, more) => Object.fromEntries(COMPUTERS.map((computer) => [computer, { version, day: TODAY - 14, problems: [], ...more }]));
const only = (computers, on) => Object.fromEntries(computers.map((computer) => [computer, on[computer]]));
const line = (name, version, problems = []) => ({ line: name, on: every(version, { day: TODAY - 9, problems }) });
const UNIX = COMPUTERS.filter((computer) => computer !== 'windows-x64');
/** An app under the names that it has in winget, in Homebrew's list and on Flathub. */
const app = (version, winget, cask, flatpak) => ({
  ...(winget && { 'windows-x64': { id: `winget:${winget}`, version, day: TODAY - 2 } }),
  ...(cask && Object.fromEntries(['macos-arm64', 'macos-x64'].map((computer) => [computer, { id: `brew-cask:${cask}`, version }]))),
  ...(flatpak && { 'linux-x64': { id: `flatpak-user:${flatpak}` } }),
});

/** Two packages with known vulnerabilities come along with Git, one of them with pnpm as well. */
const PARTS = [['perl', '5.44.0', ['CVE-2026-4444', 'CVE-2026-5555']], ['libzlib', '1.3.2', ['CVE-2026-6666']]];
const SETS = [[], [0, 1], [1]];

const POPULAR = {
  'node': { on: every('27.1.0'), recommended: '26', lines: [line('26', '26.15.1'), line('24', '24.24.0', ['CVE-2026-1111'])], twin: { on: every('27.0.0'), lines: [line('26', '26.15.1'), line('24', '24.24.0')] } },
  'python': { on: every('3.15.3', { problems: ['CVE-2026-2222', 'CVE-2026-3333'], newer: { version: '3.15.4', day: TODAY - 1, problems: [] } }), lines: [line('3.15', '3.15.3'), line('3.14', '3.14.9')] },
  'conda:git': { on: { ...every('2.56.1', { along: [25, 62, 12, 1] }), 'windows-x64': { version: '2.56.1', day: TODAY - 14, problems: [], along: [1, 90] } } },
  'conda:pnpm': { on: every('12.30.1', { along: [19, 81, 9, 2] }) },
  'conda:gh': { on: every('2.108.0', { along: [0, 13] }) },
  'conda:ripgrep': { on: every('16.0.0', { problems: undefined, along: [3, 2.2, 1] }) },
  'conda:fd-find': { on: every('10.5.2', { along: [3, 1.3] }) },
  'conda:tmux': { on: only(UNIX, every('3.8a_', { along: [3, 1.6, 1] })) },
  'conda:curl': { on: only(UNIX, every('8.24.0', { along: [9, 5] })) },
  'conda:erlang': { on: { ...only(UNIX, every('29.2', { along: [8, 90] })), 'windows-x64': { id: 'erlang' } } },
  'conda:elixir': { on: { ...only(UNIX, every('1.20.5', { along: [9, 97] })), 'windows-x64': { id: 'elixir' } } },
  'conda:wget': { on: { ...only(UNIX, every('1.25.0', { along: [5, 3] })), ...app('1.21.4', 'JernejSimoncic.Wget') } },
  'winget:Microsoft.VisualStudioCode': { on: app('1.151.1', 'Microsoft.VisualStudioCode', 'visual-studio-code', 'com.visualstudio.code') },
  'winget:Google.Chrome': { on: app('159.0.8154.113', 'Google.Chrome', 'google-chrome') },
  'winget:GodotEngine.GodotEngine': { on: { 'windows-x64': { id: 'winget:GodotEngine.GodotEngine', version: '4.8', day: TODAY - 9, hidden: true }, ...app('4.8', undefined, 'godot') } },
  'winget:Docker.DockerDesktop': { on: app('4.103.0', 'Docker.DockerDesktop', 'docker-desktop') },
  'winget:Microsoft.VCRedist.2015+.x64': { on: app('14.52.37029.0', 'Microsoft.VCRedist.2015+.x64'), twin: { on: only(['windows-x64'], every('14.52.37029')), lines: [] } },
};

const row = (name, about, more) => packRow({ name, about, kind: 'tool', on: every('1.2.0', { day: TODAY - 40, problems: undefined }), ...more });
const different = every('1.1');
different['macos-arm64'].version = '1.2';
different['windows-x64'].version = '1.3';

const CONDA = [
  row('air', 'An R formatter'),
  row('numpy', 'Numbers and arrays', { kind: 'python', on: every('1.2.0') }),
  row('zlib', 'Compression', { kind: 'library' }),
  row('uneven', 'Differs by system', { on: different }),
  row('only-linux', 'Runs on Linux', { on: only(['linux-x64'], every('1.2.0')) }),
  row('no-old-macs', 'Runs on newer Macs', { on: only(['linux-x64', 'macos-arm64', 'windows-x64', 'linux-arm64'], every('1.2.0')) }),
  row('gap', 'Has another name on Windows', { on: { ...only(UNIX, every('1.2.0')), 'windows-x64': { id: 'aqua:Owner/gap' } } }),
  ...Array.from({ length: 70 }, (_, i) => row(`filler-${String(i).padStart(2, '0')}`, 'One of many')),
];
const MISE = [row('air', 'Live reload for Go', { on: every(undefined, { day: undefined, problems: undefined }) })];
const APPS = [
  packRow({ name: 'Steam', about: 'Video games', kind: 'app', words: [], on: app('2.10', 'Valve.Steam', 'steam') }),
  packRow({ name: 'PowerToys', about: 'Small helpers for Windows', kind: 'app', words: [], on: app('0.96.1', 'Microsoft.PowerToys') }),
];
const AQUA = [row('FiloSottile/yubikey-agent', 'Keeps SSH keys on a YubiKey', { on: only(UNIX, every(undefined, { day: undefined, problems: undefined })) })];

/** What the page downloads. "hours" is how long ago the list was made. */
export function lists(hours = 0) {
  const made = Math.floor(Date.now() / 1000) - hours * 3600 - 60;
  const tools = Object.fromEntries(Object.entries(POPULAR).map(([id, one]) => [id, packPopular(one)]));
  const along = { format: FORMAT, made, tools: { air: [1, 4.5, 0, 1], numpy: [12, 9, 4], zlib: [0, 0.1] }, parts: [PARTS[1]], sets: [[], [0]] };
  return {
    popular: { format: FORMAT, made, total: Object.keys(POPULAR).length + CONDA.length + MISE.length + AQUA.length + APPS.length, tools, parts: PARTS, sets: SETS },
    packages: { format: FORMAT, made, conda: CONDA, mise: MISE, aqua: AQUA },
    apps: { format: FORMAT, made, apps: APPS },
    ...Object.fromEntries(COMPUTERS.map((computer) => [`along-${computer}`, along])),
  };
}
