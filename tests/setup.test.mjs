import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SYSTEMS } from '../src/core/list.js';
import { EMPTY, change, entryFor, pinning, readyTools, resolve } from '../src/core/setup.js';
import { MOST_TOOLS } from '../src/core/share.js';

const every = (version) => ({ linux: version, macos: version, windows: version });
const line = (name, version) => ({ line: name, systems: SYSTEMS, versions: every(version), day: 1, problems: [] });
const tool = (id, more) => [id, { id, name: id, systems: SYSTEMS, versions: every('1.0'), shared: '1.0', lines: [], problems: [], words: [], ...more }];
const tools = new Map([
  tool('node', { versions: every('28.0.0'), shared: '28.0.0', recommended: '26', lines: [line('28', '28.0.0'), line('26', '26.15.1')] }),
  tool('conda:git', { versions: every('2.56.1'), shared: '2.56.1' }),
  tool('conda:tmux', { systems: ['linux', 'macos'], versions: { linux: '3.8', macos: '3.7' }, shared: undefined }),
  tool('manual:docker', { byHand: true, systems: [], versions: {} }),
]);
const setup = { name: 'Web 101', tools: [{ id: 'node', version: '26' }, { id: 'conda:git' }, { id: 'conda:tmux' }, { id: 'manual:docker' }] };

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
  assert.deepEqual(change(setup, { type: 'remove', ids: ['node', 'conda:tmux', 'left-pad'] }), { name: 'Web 101', tools: [{ id: 'conda:git' }, { id: 'manual:docker' }] });
  assert.equal(change(setup, { type: 'name', name: 'x'.repeat(100) }).name.length, 60);
  assert.throws(() => change(setup, { type: 'constructor' }));
});

const KITS = [
  { id: 'starter', name: 'Starter', tools: ['node', 'conda:git', 'manual:docker'] },
  { id: 'web', name: 'Web class', tools: ['node', 'conda:git'] },
  { id: 'shell', name: 'Shell', tools: ['conda:git', 'conda:tmux'] },
];
const click = (from, ...ids) => ids.reduce((state, id) => {
  const kit = KITS.find((one) => one.id === id);
  return change(state, { type: 'kit', kit, kits: KITS, entries: kit.tools.map((one) => entryFor(tools.get(one))) });
}, from);
const names = ({ tools: entries }) => entries.map(({ id }) => id.replace(/^.*:/, '')).join(' ');

test('switching a kit on and off again leaves everything as it was', () => {
  assert.equal(names(click(EMPTY, 'starter')), 'node git docker');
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
  assert.equal(names(click(EMPTY, 'starter', 'web')), 'docker');
  assert.equal(names(click(EMPTY, 'web', 'starter', 'web')), 'docker');
  const opened = { name: 'From a link', tools: [{ id: 'node' }, { id: 'conda:git' }, { id: 'conda:tmux' }] };
  assert.equal(names(click(opened, 'web')), 'tmux');
  const pinned = change(change(click(EMPTY, 'web'), { type: 'pin', tools }), { type: 'version', id: 'node', version: '28' });
  assert.equal(names(click(pinned, 'web')), '');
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
  assert.deepEqual(pinning(setup, tools), { on: false, able: 2, never: ['conda:tmux'] });
  const pinned = change(setup, { type: 'pin', tools });
  assert.deepEqual(pinned.tools.map(({ id, version }) => [id, version]), [['node', '26.15.1'], ['conda:git', '2.56.1'], ['conda:tmux', undefined], ['manual:docker', undefined]]);
  assert.deepEqual(pinning(pinned, tools), { on: true, able: 2, never: ['conda:tmux'] });
  assert.deepEqual(change(pinned, { type: 'unpin', tools }), setup);
  assert.deepEqual(change(change(click(EMPTY, 'web'), { type: 'pin', tools }), { type: 'unpin', tools }), click(EMPTY, 'web'));
  assert.deepEqual(change({ name: '', tools: [{ id: 'node', version: '26.15.1' }, { id: 'conda:git', version: '2.55' }] }, { type: 'unpin', tools }).tools, [{ id: 'node', version: '26' }, { id: 'conda:git' }]);
});

test('only tools from the list that work on this system go into a command', () => {
  const odd = { name: '', tools: [...setup.tools, { id: 'conda:made-up' }, { id: 'left-pad' }] };
  const states = (complete, system) => resolve(odd, tools, system, complete).map(({ state }) => state);
  assert.deepEqual(states(true, 'linux'), ['ready', 'ready', 'ready', 'by-hand', 'unknown', 'unknown']);
  assert.deepEqual(states(false, 'windows'), ['ready', 'ready', 'missing', 'by-hand', 'loading', 'loading']);
  assert.deepEqual(readyTools(resolve(change(odd, { type: 'pin', tools }), tools, 'windows', true)), [{ id: 'node', version: '26.15.1' }, { id: 'conda:git', version: '2.56.1' }]);
});
