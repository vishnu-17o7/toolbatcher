import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toInstall } from '../src/core/commands.js';
import { COMPUTERS, DAY } from '../src/core/list.js';
import { EMPTY, addUp, change, changedBy, entryFor, pinning, readyItems, resolve } from '../src/core/setup.js';
import { MOST_TOOLS, writeLink } from '../src/core/share.js';

const TODAY = 20816;
const NOW = TODAY * DAY + DAY / 2;
const every = (version, more) => Object.fromEntries(COMPUTERS.map((computer) => [computer, { version, day: TODAY - 9, problems: [], ...more }]));
const line = (name, version) => ({ line: name, on: every(version) });
const tool = (id, more) => [id, { id, name: id.replace('conda:', ''), group: 'x', on: every('1.0'), shared: '1.0', lines: [], words: [], ...more }];
const tools = new Map([
  tool('node', { on: every('28.0.0'), shared: '28.0.0', recommended: '26', lines: [line('28', '28.0.0'), line('26', '26.15.1')] }),
  tool('conda:git', { on: every('2.56.1', { newer: { version: '2.57.0', day: TODAY - 2, problems: [] }, along: { count: 25, size: 62, unchecked: 12, bad: [{ name: 'perl', version: '5', problems: ['CVE-1'] }] } }), shared: '2.56.1' }),
  tool('conda:tmux', { on: { 'linux-x64': { version: '3.8' }, 'macos-arm64': { version: '3.7' }, 'windows-x64': { id: 'aqua:tmux/tmux-windows' } }, shared: undefined }),
  tool('conda:rare', { group: undefined, on: { 'linux-x64': { version: '1.0', problems: [] } } }),
  tool('conda:elixir', { on: { 'linux-x64': { version: '1.20' }, 'windows-x64': { id: 'elixir' } }, needs: { windows: ['winget:Runtime', 'erlang'] } }),
  tool('conda:dust', { needs: { windows: ['winget:Runtime'] } }),
  tool('winget:Runtime', { group: undefined, stays: true, on: { 'windows-x64': { id: 'winget:Runtime', version: '14.52' } } }),
  tool('conda:curl', { on: { 'linux-x64': { version: '8.24.0' } }, skip: { windows: 'there' } }),
  tool('conda:php', {
    on: { 'linux-x64': { version: '8.6.1' }, 'windows-x64': { id: 'winget:PHP.PHP.8.6', version: '8.6.0' } },
    lines: [['8.6', '8.6.1', '8.6.0'], ['8.5', '8.5.14', '8.5.13'], ['8.1', '8.1.34']].map(([name, linux, windows]) => ({ line: name, on: { 'linux-x64': { version: linux }, ...(windows && { 'windows-x64': { id: `winget:PHP.PHP.${name}`, version: windows, hidden: true } }) } })),
  }),
  // An app that people on Linux get from its website.
  tool('winget:Docker.DockerDesktop', { link: 'https://docs.docker.com/', shared: undefined, on: { 'windows-x64': { id: 'winget:Docker.DockerDesktop', version: '4.103.0' }, 'macos-arm64': { id: 'brew-cask:docker-desktop', version: '4.103.0' } } }),
]);
const [, erlang] = tool('conda:erlang', { name: 'Erlang', on: { 'linux-x64': { version: '29.2' }, 'windows-x64': { id: 'erlang' } } });
for (const id of ['conda:erlang', 'erlang']) tools.set(id, erlang);
const DOCKER = { id: 'winget:Docker.DockerDesktop' };
const setup = { name: 'Web 101', tools: [{ id: 'node', version: '26' }, { id: 'conda:git' }, { id: 'conda:tmux' }, DOCKER] };

test('tools are added once, and never more than fit into a link', () => {
  const one = change(EMPTY, { type: 'add', tools: [{ id: 'node' }, { id: 'conda:git' }] });
  assert.deepEqual(one, { name: '', tools: [{ id: 'node' }, { id: 'conda:git' }] });
  const two = change(one, { type: 'add', tools: [{ id: 'conda:git', version: '1' }, { id: 'conda:tmux' }] });
  assert.deepEqual(two, { name: '', tools: [{ id: 'node' }, { id: 'conda:git' }, { id: 'conda:tmux' }] });
  const many = Array.from({ length: MOST_TOOLS + 5 }, (_, i) => ({ id: `conda:t${i}` }));
  assert.equal(change(EMPTY, { type: 'add', tools: many }).tools.length, MOST_TOOLS);
});

test('versions, names and tools can be changed and removed', () => {
  assert.deepEqual(change(setup, { type: 'version', id: 'node', version: '28' }).tools[0], { id: 'node', version: '28' });
  assert.deepEqual(change(setup, { type: 'version', id: 'node', version: '' }).tools[0], { id: 'node' });
  assert.deepEqual(change(setup, { type: 'remove', ids: ['node', 'conda:tmux', 'left-pad'] }), { name: 'Web 101', tools: [{ id: 'conda:git' }, DOCKER] });
  assert.equal(change(setup, { type: 'name', name: 'x'.repeat(100) }).name.length, 60);
  assert.throws(() => change(setup, { type: 'constructor' }));
});

test('one tool can come early, until somebody picks another version', () => {
  const early = change(setup, { type: 'early', id: 'conda:git', on: true });
  const [, git] = resolve(early, tools, 'linux-x64', { now: NOW });
  assert.deepEqual([git.get.version, git.get.early, git.get.along], ['2.57.0', true, undefined]);
  assert.deepEqual(toInstall(git), { id: 'conda:git', version: undefined, wait: 1 });
  assert.equal(writeLink(early), writeLink(setup));
  assert.equal(toInstall(resolve(change(early, { type: 'early', id: 'conda:git', on: false }), tools, 'linux-x64', { now: NOW })[1]).wait, undefined);
  assert.deepEqual(change(early, { type: 'version', id: 'conda:git', version: '2.55' }).tools[1], { id: 'conda:git', version: '2.55' });
  assert.deepEqual(change(early, { type: 'pin', tools }).tools[1], { id: 'conda:git', version: '2.56.1', before: null });
  // Nothing is waiting for Node, so there is nothing to have early.
  assert.equal(resolve(change({ name: '', tools: [{ id: 'node' }] }, { type: 'early', id: 'node', on: true }), tools, 'linux-x64', { now: NOW })[0].get.version, '28.0.0');
});

const KITS = [
  { id: 'starter', name: 'Starter', tools: ['node', 'conda:git', DOCKER.id] },
  { id: 'web', name: 'Web class', tools: ['node', 'conda:git'] },
  { id: 'shell', name: 'Shell', tools: ['conda:git', 'conda:tmux'] },
];
const clickOn = (id) => {
  const kit = KITS.find((one) => one.id === id);
  return { type: 'kit', kit, kits: KITS, entries: kit.tools.map((one) => entryFor(tools.get(one))) };
};
const click = (from, ...ids) => ids.reduce((state, id) => change(state, clickOn(id)), from);
const names = ({ tools: entries }) => entries.map(({ id }) => id.replace(/^.*[:.]/, '')).join(' ');

test('switching a kit on and off again leaves everything as it was', () => {
  assert.equal(names(click(EMPTY, 'starter')), 'node git DockerDesktop');
  assert.equal(click(EMPTY, 'starter').name, 'Starter');
  assert.equal(names(click(EMPTY, 'starter', 'starter')), '');
  assert.equal(click(EMPTY, 'starter', 'starter').name, '');
  const mine = change(EMPTY, { type: 'add', tools: [{ id: 'conda:git', version: '2.55' }] });
  assert.equal(names(click(mine, 'web')), 'git node');
  assert.deepEqual(click(mine, 'web', 'web').tools, mine.tools);
});

test('a kit that goes leaves what another kit needs, and a click always does something', () => {
  assert.equal(names(click(EMPTY, 'web', 'shell', 'web')), 'git tmux');
  assert.equal(names(click(EMPTY, 'web', 'shell', 'web', 'shell')), '');
  assert.equal(names(click(EMPTY, 'starter', 'web')), 'DockerDesktop');
  assert.equal(names(click(EMPTY, 'web', 'starter', 'web')), 'DockerDesktop');
  const opened = { name: 'From a link', tools: [{ id: 'node' }, { id: 'conda:git' }, { id: 'conda:tmux' }] };
  assert.equal(names(click(opened, 'web')), 'tmux');
  const pinned = change(change(click(EMPTY, 'web'), { type: 'pin', tools }), { type: 'version', id: 'node', version: '28' });
  assert.equal(names(click(pinned, 'web')), '');
});

test('what a click on a kit would change is known before it, and what stays is not part of that', () => {
  const mine = change(EMPTY, { type: 'add', tools: [{ id: 'conda:git' }, { id: 'conda:tmux' }] });
  assert.deepEqual(changedBy(EMPTY, clickOn('web')), ['node', 'conda:git']);
  assert.deepEqual(changedBy(mine, clickOn('web')), ['node']);
  assert.deepEqual(changedBy(click(mine, 'web'), clickOn('web')), ['node']);
  assert.deepEqual(changedBy(click(EMPTY, 'web', 'shell'), clickOn('web')), ['node']);
  assert.deepEqual(changedBy(mine, { type: 'open', setup: { name: 'Older', tools: [{ id: 'conda:git', version: '2.55' }, { id: 'node' }] } }), ['conda:tmux', 'node']);
  assert.deepEqual(changedBy(mine, { type: 'clear' }), ['conda:git', 'conda:tmux']);
});

test('the name of a kit goes with the kit, but a name that somebody typed stays', () => {
  const typed = change(click(EMPTY, 'web'), { type: 'name', name: 'Web 101' });
  assert.equal(click(typed, 'web').name, 'Web 101');
  assert.equal(click(EMPTY, 'web', 'shell').name, 'Web class');
  assert.equal(click(EMPTY, 'web', 'shell', 'shell').name, 'Web class');
  assert.equal(click(EMPTY, 'web', 'shell', 'web').name, '');
  assert.equal(change(click(EMPTY, 'web'), { type: 'remove', ids: ['node'] }).name, 'Web class');
  assert.equal(change(click(EMPTY, 'web'), { type: 'remove', ids: ['node', 'conda:git'] }).name, '');
  assert.equal(change(typed, { type: 'remove', ids: ['node', 'conda:git'] }).name, 'Web 101');
});

test('removing everything can be taken back until something new is added', () => {
  const empty = change(setup, { type: 'clear' });
  assert.deepEqual(empty, { ...EMPTY, removed: setup });
  assert.deepEqual(change(empty, { type: 'restore' }), setup);
  assert.deepEqual(change(change(empty, { type: 'add', tools: [{ id: 'node' }] }), { type: 'restore' }), { name: '', tools: [{ id: 'node' }] });
});

test('a tool starts on the line that is looked after for longest', () => {
  assert.deepEqual(entryFor(tools.get('node')), { id: 'node', version: '26' });
  assert.deepEqual(entryFor(tools.get('node'), '28'), { id: 'node', version: '28' });
  assert.deepEqual(entryFor(tools.get('conda:git')), { id: 'conda:git' });
});

test('pinning writes exact versions, and undoing it brings back the choice from before', () => {
  assert.deepEqual(pinning(EMPTY, tools), { on: false, able: 0, never: [] });
  assert.deepEqual(pinning(setup, tools), { on: false, able: 2, never: ['tmux'] });
  const pinned = change(setup, { type: 'pin', tools });
  assert.deepEqual(pinned.tools.map(({ id, version }) => [id, version]), [['node', '26.15.1'], ['conda:git', '2.56.1'], ['conda:tmux', undefined], [DOCKER.id, undefined]]);
  assert.deepEqual(pinning(pinned, tools), { on: true, able: 2, never: ['tmux'] });
  assert.deepEqual(pinning({ name: '', tools: [DOCKER] }, tools), { on: false, able: 0, never: [] });
  assert.deepEqual(change(pinned, { type: 'unpin', tools }), setup);
  assert.deepEqual(change(change(click(EMPTY, 'web'), { type: 'pin', tools }), { type: 'unpin', tools }), click(EMPTY, 'web'));
  assert.deepEqual(change({ name: '', tools: [{ id: 'node', version: '26.15.1' }, { id: 'conda:git', version: '2.55' }] }, { type: 'unpin', tools }).tools, [{ id: 'node', version: '26' }, { id: 'conda:git' }]);
});

test('only tools from the list that work on this computer go into a command', () => {
  const odd = { name: '', tools: [...setup.tools, { id: 'conda:made-up' }, { id: 'left-pad' }] };
  const states = (complete, computer) => resolve(odd, tools, computer, { complete }).map(({ state }) => state);
  assert.deepEqual(states(true, 'linux-x64'), ['ready', 'ready', 'ready', 'by-hand', 'unknown', 'unknown']);
  assert.deepEqual(states(false, 'macos-x64'), ['ready', 'ready', 'missing', 'by-hand', 'loading', 'loading']);
  const items = readyItems(resolve(change(odd, { type: 'pin', tools }), tools, 'macos-x64', { complete: true }));
  assert.deepEqual(items.map(toInstall), [{ id: 'node', version: '26.15.1', wait: undefined }, { id: 'conda:git', version: '2.56.1', wait: undefined }]);
});

test('a tool can have another name on another computer', () => {
  const [item] = resolve({ tools: [{ id: 'conda:tmux' }] }, tools, 'windows-x64', { complete: true });
  assert.deepEqual([item.state, item.get.version, toInstall(item).id], ['ready', undefined, 'aqua:tmux/tmux-windows']);
});

test('an app goes by the name that it has where this computer gets it from, always in its newest version', () => {
  const [windows, mac] = ['windows-x64', 'macos-arm64'].map((computer) => resolve({ tools: [{ ...DOCKER, version: '4.1' }] }, tools, computer, { complete: true })[0]);
  assert.deepEqual([toInstall(windows), toInstall(mac)], [DOCKER, { id: 'brew-cask:docker-desktop' }]);
  assert.deepEqual([mac.state, mac.get.version, mac.get.problems, mac.get.alone], ['ready', '4.103.0', undefined, true]);
  assert.deepEqual(['macos-x64', 'linux-x64'].map((computer) => resolve({ tools: [DOCKER] }, tools, computer, { complete: true })[0].state), ['by-hand', 'by-hand']);
});

test('winget can have a package for each line of versions', () => {
  const get = (version, computer = 'windows-x64') => resolve({ tools: [{ id: 'conda:php', version }] }, tools, computer, { complete: true })[0];
  assert.deepEqual([undefined, '8.6', '8.5', '8.5.13', '8.5.14'].map((version) => toInstall(get(version)).id), ['8.6', '8.6', '8.5', '8.5', '8.5'].map((line) => `winget:PHP.PHP.${line}`));
  assert.deepEqual([get('8.5').get.version, get('8.1').state, get('8.1', 'linux-x64').get.version], ['8.5.13', 'missing', '8.1.34']);
  assert.deepEqual(toInstall(get('8.5')), { id: 'winget:PHP.PHP.8.5', hidden: true });
  assert.deepEqual(toInstall(get('8.5', 'linux-x64')), { id: 'conda:php', version: '8.5', wait: undefined });
});

test('what a tool needs on some system is installed before it, once, and also when nobody chose it', () => {
  const lines = (entries, computer) => readyItems(resolve({ tools: entries }, tools, computer, { complete: true })).map((item) => [toInstall(item).id, item.entry.version, item.neededBy]);
  const [elixir, dust] = [{ id: 'conda:elixir' }, { id: 'conda:dust' }];
  const runtime = ['winget:Runtime', undefined, 'elixir'];
  assert.deepEqual(lines([elixir, dust], 'linux-x64'), [['conda:elixir', undefined, undefined], ['conda:dust', undefined, undefined]]);
  assert.deepEqual(lines([{ id: 'node' }, elixir, dust], 'windows-x64'), [['node', undefined, undefined], runtime, ['erlang', undefined, 'elixir'], ['elixir', undefined, undefined], ['conda:dust', undefined, undefined]]);
  // Somebody who also chose it decides on its version, wherever it stands and whatever they call it.
  assert.deepEqual(lines([elixir, { id: 'node' }, { id: 'conda:erlang', version: '28' }], 'windows-x64'), [runtime, ['erlang', '28', undefined], ['elixir', undefined, undefined], ['node', undefined, undefined]]);
  assert.deepEqual(lines([{ id: 'erlang' }, elixir, { id: 'winget:Runtime' }], 'windows-x64'), [['erlang', undefined, undefined], ['winget:Runtime', undefined, undefined], ['elixir', undefined, undefined]]);
  // Other programs may need it later, so what removes the tools has to know about it.
  assert.deepEqual(resolve({ tools: [dust] }, tools, 'windows-x64', { complete: true }).map(toInstall), [{ id: 'winget:Runtime', stays: true }, { id: 'conda:dust', version: undefined, wait: undefined }]);
});

test('a tool that a system has already gets no line there', () => {
  const [item] = resolve({ tools: [{ id: 'conda:curl' }] }, tools, 'windows-x64', { complete: true });
  assert.deepEqual([item.state, readyItems([item])], ['there', []]);
});

test('what comes along is added up, and what is not known is counted too', () => {
  const along = { 'linux-x64': { tools: { rare: [3, 1.5, 2] }, parts: [], sets: [[]] } };
  const all = { tools: [{ id: 'conda:git' }, { id: 'node' }, { id: 'conda:tmux' }, { id: 'conda:rare' }] };
  assert.deepEqual(addUp(resolve(all, tools, 'linux-x64', { along })), { tools: 4, others: 28, size: 63.5, unchecked: 15, unknown: 2 });
  assert.deepEqual(addUp(resolve(all, tools, 'linux-x64', {})), { tools: 4, others: 25, size: 62, unchecked: 13, unknown: 3 });
  assert.deepEqual(addUp([]), { tools: 0, others: 0, size: 0, unchecked: 0, unknown: 0 });
  assert.deepEqual(addUp(readyItems(resolve({ tools: [DOCKER, { id: 'conda:git' }] }, tools, 'windows-x64', {}))), { tools: 1, others: 25, size: 62, unchecked: 12, unknown: 1 });
});
