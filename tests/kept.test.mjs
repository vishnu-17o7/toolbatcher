import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MOST_KEPT, forget, keep, readKept, withoutTwins, writeKept } from '../src/core/kept.js';
import { EMPTY, change } from '../src/core/setup.js';

const setup = (id, ...tools) => ({ id, name: '', tools: tools.map((tool) => ({ id: tool })) });
const ids = (kept) => kept.map(({ id }) => id);

test('what the browser stored comes back as it was', () => {
  const kept = keep(keep([], { id: 100, name: 'Web 101', tools: [{ id: 'node', version: '26' }, { id: 'conda:git' }] }, 150), setup(200, 'jq'), 250);
  const [, web] = readKept(writeKept(kept));
  assert.deepEqual(web, { id: 100, at: 150, link: '#tools=node@26,conda:git&name=Web+101', name: 'Web 101', tools: [{ id: 'node', version: '26' }, { id: 'conda:git' }] });
  assert.deepEqual(readKept(writeKept(kept)).map(({ link }) => link), kept.map(({ link }) => link));
});

test('nothing strange in the storage gets any further', () => {
  for (const text of ['', 'null', '{', '{}', '"x"', '[null, 1, "x", {}]', '[{"id":1,"at":2}]', '[{"id":"1","at":2,"link":"#tools=node"}]', '[{"id":1,"at":2,"link":"#tools=$(id)"}]', undefined]) {
    assert.deepEqual(readKept(text), [], text);
  }
  const [one] = readKept('[{"id":1,"at":2,"link":"#tools=node;rm -rf,conda:git&name=%E2%80%AEx","more":true}]');
  assert.deepEqual(one, { id: 1, at: 2, link: '#tools=conda:git&name=x', name: 'x', tools: [{ id: 'conda:git' }] });
});

test('they stay in the order they were started in, and the one nobody opens goes first', () => {
  let kept = [];
  for (let id = 1; id <= MOST_KEPT; id++) kept = keep(kept, setup(id, `conda:t${id}`), id);
  kept = keep(kept, setup(1, 'conda:t1', 'jq'), 50);
  assert.deepEqual(ids(kept), [8, 7, 6, 5, 4, 3, 2, 1]);
  kept = keep(kept, setup(60, 'node'), 60);
  assert.deepEqual(ids(kept), [60, 8, 7, 6, 5, 4, 3, 1]);
  assert.deepEqual(ids(forget(kept, 7)), [60, 8, 6, 5, 4, 3, 1]);
  assert.equal(keep(kept, setup(70), 70), kept);
});

test('the same setup is only there once, the one that was open last', () => {
  const kept = [setup(1, 'node'), setup(2, 'jq'), setup(3, 'node')].reduce((all, one, i) => keep(all, one, [30, 20, 10][i]), []);
  assert.deepEqual(ids(withoutTwins(kept)), [2, 1]);
});

test('a setup has the moment of its first tool as its number, until everything is removed', () => {
  const first = change(EMPTY, { type: 'add', tools: [{ id: 'node' }], at: 5 });
  assert.deepEqual([first.id, first.isNew], [5, true]);
  const more = change(first, { type: 'add', tools: [{ id: 'jq' }], at: 9 });
  assert.equal(more.id, 5);
  const none = change(more, { type: 'clear', at: 10 });
  assert.equal(none.id, undefined);
  assert.equal(change(none, { type: 'restore', at: 11 }).id, 5);
  assert.equal(change(none, { type: 'add', tools: [{ id: 'jq' }], at: 12 }).id, 12);
  assert.deepEqual(change(none, { type: 'open', setup: { id: 3, at: 4, link: '#', name: 'Old', tools: [{ id: 'go' }] }, at: 13 }), { id: 3, name: 'Old', tools: [{ id: 'go' }] });
  // One from a stranger's link has none before somebody accepts it.
  const foreign = change(none, { type: 'open', setup: { name: '', tools: [{ id: 'go' }] }, at: 14 });
  assert.equal(foreign.id, undefined);
  assert.equal(change(foreign, { type: 'accept', at: 15 }).id, 15);
});
