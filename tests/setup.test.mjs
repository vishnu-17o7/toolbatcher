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

test('tools are added once, and a kit gives its name only to an empty setup', () => {
  const one = change(EMPTY, { type: 'add', name: 'Starter', tools: [{ id: 'node' }, { id: 'conda:git' }] });
  assert.deepEqual(one, { name: 'Starter', tools: [{ id: 'node' }, { id: 'conda:git' }] });
  const two = change(one, { type: 'add', name: 'Other', tools: [{ id: 'conda:git', version: '1' }, { id: 'conda:tmux' }] });
  assert.deepEqual(two, { name: 'Starter', tools: [{ id: 'node' }, { id: 'conda:git' }, { id: 'conda:tmux' }] });
  const many = Array.from({ length: MOST_TOOLS + 5 }, (_, i) => ({ id: `conda:t${i}` }));
  assert.equal(change(EMPTY, { type: 'add', tools: many }).tools.length, MOST_TOOLS);
});

test('versions, names and tools can be changed and removed', () => {
  assert.deepEqual(change(setup, { type: 'version', id: 'node', version: '28' }).tools[0], { id: 'node', version: '28' });
  assert.deepEqual(change(setup, { type: 'version', id: 'node', version: '' }).tools[0], { id: 'node' });
  assert.equal(change(setup, { type: 'remove', id: 'node' }).tools.length, 3);
  assert.equal(change(setup, { type: 'name', name: 'x'.repeat(100) }).name.length, 60);
  assert.deepEqual(change(setup, { type: 'clear' }), EMPTY);
  assert.throws(() => change(setup, { type: 'constructor' }));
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
  assert.deepEqual(change({ name: '', tools: [{ id: 'node', version: '26.15.1' }, { id: 'conda:git', version: '2.55' }] }, { type: 'unpin', tools }).tools, [{ id: 'node', version: '26' }, { id: 'conda:git' }]);
});

test('only tools from the list that work on this system go into a command', () => {
  const odd = { name: '', tools: [...setup.tools, { id: 'conda:made-up' }, { id: 'left-pad' }] };
  const states = (complete, system) => resolve(odd, tools, system, complete).map(({ state }) => state);
  assert.deepEqual(states(true, 'linux'), ['ready', 'ready', 'ready', 'by-hand', 'unknown', 'unknown']);
  assert.deepEqual(states(false, 'windows'), ['ready', 'ready', 'missing', 'by-hand', 'loading', 'loading']);
  assert.deepEqual(readyTools(resolve(change(odd, { type: 'pin', tools }), tools, 'windows', true)), [{ id: 'node', version: '26.15.1' }, { id: 'conda:git', version: '2.56.1' }]);
});
