import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { oneListing } from '../web/js/features.js';
import { Scorer, readTrees, calibrate } from '../web/js/model.js';
import { buildQueue, pickSlots } from '../web/js/queue.js';

const load = async (name) => JSON.parse(await readFile(new URL(`../web/model/${name}`, import.meta.url), 'utf8'));
const [card, trees, cases] = await Promise.all(['model_card.json', 'long_stay.trees.json', 'parity.json'].map(load));
const scorer = new Scorer(card, readTrees(trees));

test('JavaScript builds the same features as Python, including emoji, Chinese and absurd values', () => {
  for (const known of cases) {
    assert.deepEqual(Array.from(oneListing(known.listing)), known.features, known.listing.name);
  }
});

test('JavaScript gives the same chances as Python', async () => {
  const result = await scorer.check(cases, 1e-5);
  assert.equal(result.matched, cases.length, `largest difference ${result.largest}`);
});

test('a worse advert never moves an animal in the match queue', async () => {
  for (const { listing } of cases) {
    const before = await scorer.score(listing);
    const after = await scorer.score({ ...listing, photos: 0, videos: 0, description: '', name: '', fee: 1_000 });
    assert.equal(after.queue, before.queue);
  }
});

test('calibrators stay in order, stay inside their limits and never return a non-number', () => {
  for (const map of Object.values(card.calibrators)) {
    let last = 0;
    for (let m = -20; m <= 20; m += 0.05) {
      const p = calibrate(map, m);
      assert.ok(p >= last && p >= 0.01 && p <= 0.99);
      last = p;
    }
  }
  const stairs = { kind: 'isotonic', x: [-1, 0, 0.5, 2], y: [0.1, 0.1, 0.3, 0.6] };
  assert.deepEqual([-9, -1, 0.25, 0.5, 9].map((m) => +calibrate(stairs, m).toFixed(6)), [0.1, 0.1, 0.2, 0.3, 0.6]);
});

test('results are published only for a model trained on the real listings', () => {
  assert.equal(card.metrics !== null, card.trained_on === 'adoption_prediction');
});

test('slots go to the highest scores with at most two per rescuer', () => {
  const animals = [['a', 'x', 0.9], ['b', 'x', 0.8], ['c', 'x', 0.7], ['d', 'y', 0.6], ['e', 'z', 0.5]]
    .map(([id, rescuer, score]) => ({ id, rescuer, score }));
  assert.deepEqual([...pickSlots(animals, { slots: 3, cap: 2 })], ['a', 'b', 'd']);
  const queue = buildQueue(animals, { slots: 3, cap: 2 });
  assert.deepEqual(queue.map((q) => q.id), ['a', 'b', 'd', 'c', 'e']);
  assert.deepEqual(queue.map((q) => q.place), [1, 2, 3, 4, 5]);
  assert.deepEqual(buildQueue([...animals].reverse(), { slots: 3, cap: 2 }), queue);
});
