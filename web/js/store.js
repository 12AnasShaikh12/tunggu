// Everything the pages share: the sample data, the visitor's sandbox gifts and the sandbox clock.
import { settle, newTicket } from './ledger.js';
import { buildQueue } from './queue.js';

const KEY = 'tunggu-1', DAY = 86_400_000;
export const YOU = 'you';

async function load(name) {
  const answer = await fetch(new URL(`../data/${name}.json`, import.meta.url));
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  return answer.json();
}

// Storage can be missing or refuse. The page then works for one visit.
const recall = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const keep = (data) => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* one visit only */ } };

export const store = {
  async open() {
    [this.animals, this.rescuers, this.round, this.places, this.sample, this.costs] = await Promise.all(
      ['animals', 'rescuers', 'round', 'queue', 'payments', 'costs'].map(load));
    // With payment links in round.json the site is live: gifts go to the gateway, and the ledger is
    // the file that tools/reconcile.mjs publishes each night. Without them it is a sandbox.
    this.live = Boolean(this.round.payment_links);
    this.published = this.live ? await load('ledger') : null;
    this.byId = new Map(this.animals.map((a) => [a.id, a]));
    this.queue = this.places.queue.map((q) => ({ ...q, ...this.byId.get(q.id) }));
    this.slots = new Set(this.queue.filter((q) => q.slot).map((q) => q.id));
    this.attempts = [];
    // A Claude artifact reloads open pages when it is updated; this carries the visitor's gifts across.
    const hot = globalThis.claude?.hot, soon = new Promise((done) => { setTimeout(done, 400); });
    const carried = hot && await Promise.race([soon, new Promise((done) => { if (hot.ready) hot.ready(done); else done(hot.data); })]);
    this.reset(carried?.gifts ? carried : recall());
    hot?.snapshot?.(() => this.saved());
  },
  reset(saved) {
    const start = Date.parse(this.round.clock), sound = saved && Array.isArray(saved.gifts) && saved.clock >= start;
    this.gifts = sound ? saved.gifts.filter((g) => this.byId.has(g.animal) && Number.isInteger(g.amount)) : [];
    this.clock = sound ? saved.clock : start;
    this.reviewed = sound && Array.isArray(saved.reviewed) ? saved.reviewed : [];
    this.home = new Set([...this.animals.filter((a) => a.home).map((a) => a.id), ...(sound && Array.isArray(saved.home) ? saved.home : [])]);
    this.draft = sound ? saved.draft : undefined;
    this.save();
  },
  saved() { return { gifts: this.gifts, clock: this.clock, reviewed: this.reviewed, home: [...this.home], draft: this.draft }; },
  save() { keep(this.saved()); },

  /** The rows a gateway would report at this moment. Sandbox gifts settle one day after payment. */
  rows(assumeSettled = false) {
    const mine = this.gifts.map(({ outcome, ...gift }) => {
      const settles = Date.parse(gift.paid_at) + DAY, done = assumeSettled || settles <= this.clock;
      const status = outcome === 'paid' ? (done ? 'settled' : 'pending') : outcome;
      return { ...gift, status, settled_at: new Date(settles).toISOString() };
    });
    return [...this.sample, ...mine];
  },
  ledger(rows) {
    if (this.live && !rows) return this.published;
    return settle(this.round, this.slots, this.animals, this.rescuers, rows || this.rows(), {
      now: new Date(this.clock).toISOString(), reviewed: this.reviewed });
  },

  fee(amount) { return Math.round(amount * this.round.fee.percent / 100) + this.round.fee.fixed; },
  /** What the sponsor would add to a gift made now, counting gifts that have not settled yet. */
  preview(animal, amount) {
    if (this.live) return this.livePreview(animal, amount);
    const at = new Date(this.clock).toISOString();
    const next = { ref: 'ZZZ', animal, payer: YOU, amount, fee: this.fee(amount), status: 'settled', paid_at: at, settled_at: new Date(this.clock + DAY).toISOString() };
    return this.ledger([...this.rows(true), next]).gifts.find((g) => g.ref === 'ZZZ');
  },
  livePreview(animal, amount) {
    const book = this.published, used = book.gifts.filter((g) => g.animal === animal).reduce((n, g) => n + g.match, 0);
    if (!this.slots.has(animal)) return { match: 0, why: 'no_slot' };
    const room = Math.max(0, Math.min(this.round.payer_cap, this.round.animal_cap - used, book.pool_left));
    return { match: Math.min(amount, room), why: amount <= room ? null : room === book.pool_left ? 'pool_empty' : room === this.round.payer_cap ? 'payer_cap' : 'animal_cap' };
  },
  promised() { return this.live ? this.published : this.ledger(this.rows(true)); },

  give(animal, amount, { payer = YOU, outcome = 'paid', minutesAgo = 0 } = {}) {
    const gift = { ref: newTicket(animal), animal, payer, amount, fee: outcome === 'failed' ? 0 : this.fee(amount), outcome,
      paid_at: new Date(this.clock - minutesAgo * 60_000).toISOString() };
    this.gifts.push(gift);
    this.save();
    return gift;
  },
  skip(days) { this.clock += days * DAY; this.save(); },

  /** Where a new listing would stand if it joined today's line. Scores everyone once, on this device. */
  async placeFor(score, scorer) {
    this.scores ||= await Promise.all(this.animals.map(async (a) => ({ id: a.id, rescuer: a.rescuer, score: (await scorer.score(a.listing)).queue })));
    const queue = buildQueue([...this.scores, { id: '~new', rescuer: '~new', score }], { slots: this.round.slots, cap: this.round.rescuer_cap });
    return { ...queue.find((q) => q.id === '~new'), of: queue.length };
  },
};
