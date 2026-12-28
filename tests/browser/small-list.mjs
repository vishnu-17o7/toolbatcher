// A package list with a handful of made-up entries, so the tests never depend on today's versions.

import { DAY, FORMAT, SYSTEMS, packPopular, packRow } from '../../src/core/list.js';

const TODAY = Math.floor(Date.now() / DAY);
const every = (version) => Object.fromEntries(SYSTEMS.map((system) => [system, version]));
const line = (name, version, problems = []) => ({ line: name, systems: SYSTEMS, versions: every(version), day: TODAY - 9, problems });
const tool = (version, more) => ({ systems: SYSTEMS, versions: every(version), day: TODAY - 14, problems: [], shared: version, ...more });

const POPULAR = {
  'node': tool('27.1.0', { recommended: '26', lines: [line('26', '26.15.1'), line('24', '24.24.0', ['CVE-2026-1111'])] }),
  'python': tool('3.15.3', { problems: ['CVE-2026-2222', 'CVE-2026-3333'], newer: { version: '3.15.4', day: TODAY - 1, problems: [] }, lines: [line('3.15', '3.15.3'), line('3.14', '3.14.9')] }),
  'conda:git': tool('2.56.1'),
  'conda:pnpm': tool('12.30.1'),
  'conda:gh': tool('2.108.0'),
  'conda:ripgrep': tool('16.0.0', { problems: undefined }),
  'conda:fd-find': tool('10.5.2'),
  'conda:tmux': tool('3.8a_', { systems: ['linux', 'macos'], versions: { linux: '3.8a_', macos: '3.8a_' } }),
};

const row = (name, about, more) => packRow({ name, about, systems: SYSTEMS, kind: 'tool', versions: every('1.2.0'), day: TODAY - 40, problems: undefined, shared: '1.2.0', ...more });

const CONDA = [
  row('air', 'An R formatter'),
  row('numpy', 'Numbers and arrays', { kind: 'python', problems: [] }),
  row('zlib', 'Compression', { kind: 'library' }),
  row('uneven', 'Differs by system', { versions: { linux: '1.1', macos: '1.2', windows: '1.3' }, shared: undefined }),
  row('only-linux', 'Runs on Linux', { systems: ['linux'], versions: { linux: '1.2.0' } }),
  ...Array.from({ length: 70 }, (_, i) => row(`filler-${String(i).padStart(2, '0')}`, 'One of many')),
];
const MISE = [row('air', 'Live reload for Go', { versions: {}, day: undefined, shared: undefined })];

/** What the page downloads. "hours" is how long ago the list was made. */
export function lists(hours = 0) {
  const made = Math.floor(Date.now() / 1000) - hours * 3600 - 60;
  const tools = Object.fromEntries(Object.entries(POPULAR).map(([id, one]) => [id, packPopular(one)]));
  return {
    popular: { format: FORMAT, made, total: Object.keys(POPULAR).length + CONDA.length + MISE.length, tools },
    packages: { format: FORMAT, made, conda: CONDA, mise: MISE },
  };
}
