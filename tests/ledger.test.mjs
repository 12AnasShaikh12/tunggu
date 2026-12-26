import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, findBursts, newTicket, readTicket } from '../web/js/ledger.js';
import { checkAttempt } from '../web/js/guard.js';

const round = { pool: 200_000, ratio: 1, payer_cap: 5_000, animal_cap: 15_000, hold_days: 7, burst: { gifts: 5, minutes: 10 } };
const animals = [{ id: 'a1', rescuer: 'shelter' }, { id: 'a2', rescuer: 'mei' }, { id: 'a3', rescuer: 'shelter' }];
const rescuers = [
  { id: 'shelter', kind: 'shelter', accounts: ['bank-shelter'], receipts: 0 },
  { id: 'mei', kind: 'individual', accounts: ['bank-mei'], receipts: 0 },
];
const slots = new Set(['a1', 'a2']);
const start = Date.UTC(2027, 0, 1);
const at = (days, minutes = 0) => new Date(start + days * 86_400_000 + minutes * 60_000).toISOString();
const gift = (ref, over = {}) => ({ ref, animal: 'a1', payer: `p-${ref}`, amount: 2_500, fee: 50, status: 'settled', paid_at: at(0), settled_at: at(1), ...over });
const run = (rows, over = {}, r = round) => settle(r, slots, animals, over.rescuers || rescuers, rows, { now: at(30), ...over });
const payout = (result, id) => result.payouts.find((p) => p.rescuer === id);

test('a settled gift to a slot holder is matched and paid out after the hold', () => {
  const early = run([gift('g1')], { now: at(7) }), late = run([gift('g1')], { now: at(8) });
  assert.equal(early.gifts[0].state, 'on_hold');
  assert.equal(payout(early, 'shelter').due, 0);
  assert.equal(late.gifts[0].state, 'cleared');
  assert.equal(payout(late, 'shelter').due, 2_500 - 50 + 2_500);
});

test('unpaid, failed and refunded gifts move no money and use none of the pool', () => {
  for (const status of ['pending', 'failed', 'refunded']) {
    const result = run([gift('g1', { status })]);
    assert.equal(result.pool_left, round.pool, status);
    assert.equal(payout(result, 'shelter').due, 0, status);
  }
});

test('a gift to an animal without a slot is passed on but not matched', () => {
  const result = run([gift('g1', { animal: 'a3' })]);
  assert.deepEqual([result.gifts[0].match, result.gifts[0].why], [0, 'no_slot']);
  assert.equal(payout(result, 'shelter').due, 2_450);
});

test('a rescuer giving to their own animal unlocks nothing', () => {
  const result = run([gift('g1', { animal: 'a2', payer: 'bank-mei' })]);
  assert.deepEqual([result.gifts[0].match, result.gifts[0].why], [0, 'own_rescuer']);
});

test('a gift sent through a friend is matched but not paid until care receipts cover it', () => {
  const rows = [gift('g1', { animal: 'a2', payer: 'friend' })];
  const without = payout(run(rows), 'mei');
  assert.deepEqual([without.due, without.needs_receipts], [2_450, 2_500]);
  const some = payout(run(rows, { rescuers: [rescuers[0], { ...rescuers[1], receipts: 1_000 }] }), 'mei');
  assert.deepEqual([some.due, some.needs_receipts], [3_450, 1_500]);
});

test('caps hold per payer, per animal and for the pool', () => {
  const samePayer = run([1, 2, 3].map((i) => gift(`g${i}`, { payer: 'p', settled_at: at(i) })));
  assert.deepEqual(samePayer.gifts.map((g) => g.match), [2_500, 2_500, 0]);
  assert.equal(samePayer.gifts[2].why, 'payer_cap');
  const crowd = run(Array.from({ length: 8 }, (_, i) => gift(`g${i}`, { paid_at: at(i), settled_at: at(i + 1) })));
  assert.equal(crowd.matched, round.animal_cap);
  const small = run([gift('g1'), gift('g2')], {}, { ...round, pool: 3_000 });
  assert.deepEqual([small.matched, small.pool_left, small.gifts[1].why], [3_000, 0, 'pool_empty']);
});

test('a burst of same-size gifts waits for a person, then clears', () => {
  const rows = Array.from({ length: 6 }, (_, i) => gift(`b${i}`, { amount: 500, paid_at: at(0, i) }));
  const held = run(rows);
  assert.ok(held.gifts.every((g) => g.state === 'in_review'));
  assert.equal(payout(held, 'shelter').due, 0);
  const checked = run(rows, { reviewed: rows.map((r) => r.ref) });
  assert.ok(checked.gifts.every((g) => g.state === 'cleared'));
  assert.equal(findBursts(rows.slice(0, 4), round.burst).size, 0);
});

test('a refund after payout is recovered from the next one and returns to the pool', () => {
  const before = run([gift('g1')]), paid = { shelter: payout(before, 'shelter').due };
  const after = run([gift('g1'), gift('g1', { status: 'refunded' })], { paid });
  assert.equal(after.pool_left, round.pool);
  assert.deepEqual([payout(after, 'shelter').due, payout(after, 'shelter').recover], [0, paid.shelter]);
});

test('a ticket reported with two amounts is held for review at the lower amount', () => {
  const result = run([gift('g1'), gift('g1', { amount: 9_000 })]);
  assert.deepEqual([result.gifts.length, result.gifts[0].amount, result.gifts[0].state], [1, 2_500, 'in_review']);
});

function randomCase(seed) {
  let s = seed;
  const next = () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0; return ((s ^ (s >>> 13)) >>> 0) / 2 ** 32; };
  const pick = (list) => list[Math.floor(next() * list.length)];
  const rows = Array.from({ length: 1 + Math.floor(next() * 40) }, (_, i) => {
    const amount = 500 + Math.floor(next() * 9_500);
    const paidAt = Math.floor(next() * 12);
    return gift(`t${i}`, {
      animal: pick(['a1', 'a2', 'a3']), payer: pick(['p1', 'p2', 'p3', 'p4', 'bank-mei', 'bank-shelter', `p-${i}`]),
      amount, fee: Math.floor(amount * 0.03 * next()), status: pick(['settled', 'settled', 'settled', 'refunded', 'failed', 'pending']),
      paid_at: at(paidAt, Math.floor(next() * 60)), settled_at: at(paidAt + 1),
    });
  });
  const people = [rescuers[0], { ...rescuers[1], receipts: Math.floor(next() * 20_000) }];
  const shuffled = rows.map((r) => [next(), r]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return { rows, shuffled, options: { now: at(10), rescuers: people, paid: { shelter: Math.floor(next() * 8_000) } },
    round: { ...round, pool: Math.floor(next() * 40_000) } };
}

test('in 2,000 random rounds no sen appears or disappears, and row order and repeats change nothing', () => {
  for (let seed = 1; seed <= 2_000; seed += 1) {
    const c = randomCase(seed), result = run(c.rows, c.options, c.round);
    const total = (pick) => result.payouts.reduce((n, p) => n + pick(p), 0);
    const accounted = result.fees + result.pool_left
      + total((p) => p.paid + p.due - p.recover + p.needs_receipts + p.waiting);
    assert.equal(accounted, result.given + c.round.pool, `seed ${seed}`);
    assert.ok(result.pool_left >= 0 && result.matched <= c.round.pool);
    assert.ok(result.gifts.every((g) => g.match >= 0 && g.match <= g.amount));
    assert.deepEqual(run([...c.shuffled, ...c.rows], c.options, c.round), result, `seed ${seed}`);
  }
});

test('tickets name the animal and catch typing mistakes', () => {
  const ref = newTicket('a07', [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(readTicket(` ${ref.toLowerCase()} `), { ref, animal: 'a07', ok: true });
  let caught = 0, tried = 0;
  for (let i = 0; i < ref.length; i += 1) for (const c of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-') {
    if (c === ref[i]) continue;
    tried += 1;
    if (!readTicket(ref.slice(0, i) + c + ref.slice(i + 1)).ok) caught += 1;
  }
  assert.equal(caught, tried, 'every single-character mistake is caught');
  for (const bad of ['', 'a07', 'A07-', '<script>', 'A07-234567']) assert.equal(readTicket(bad).ok, false, bad);
});

test('the guard slows scripts and explains amounts, and lets people through', () => {
  const now = 1_000_000, ok = { amount: 2_500, openedAt: now - 9_000, now };
  assert.equal(checkAttempt(ok, []).action, 'go');
  assert.equal(checkAttempt({ ...ok, amount: 499 }, []).reason, 'too_small');
  assert.equal(checkAttempt({ ...ok, amount: 12.5 }, []).reason, 'too_small');
  assert.equal(checkAttempt({ ...ok, amount: 600_000 }, []).reason, 'too_large');
  assert.equal(checkAttempt({ ...ok, openedAt: now - 100 }, []).action, 'confirm');
  assert.equal(checkAttempt({ ...ok, trap: 'x' }, []).reason, 'automated');
  assert.equal(checkAttempt(ok, Array(3).fill({ at: now - 5, failed: true })).reason, 'failures');
  assert.equal(checkAttempt(ok, Array(5).fill({ at: now - 5 })).reason, 'attempts');
  assert.equal(checkAttempt(ok, Array(5).fill({ at: now - 700_000 })).action, 'go');
});
