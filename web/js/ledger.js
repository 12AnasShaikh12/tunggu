// Every rule that moves money, as one function with no hidden state.
//
// Input: the gateway's own payment rows. Output: who is owed what. The whole round is worked
// out again from the full list each night, so running it twice, or on rows in another order,
// gives the same answer. The website never decides that money has arrived: only a row that the
// gateway reports as settled does.
//
// Amounts are whole sen (RM 1 = 100 sen). There are no fractions to lose.

const DAY = 86_400_000, MINUTE = 60_000;
const PRECEDENCE = { pending: 0, failed: 1, settled: 2, refunded: 3 };
const time = (iso) => new Date(iso).getTime();

/** One row per ticket. A ticket reported twice with another amount or animal goes to review. */
function oneRowPerTicket(rows) {
  const kept = new Map();
  for (const row of rows) {
    if (!Number.isInteger(row.amount) || row.amount <= 0 || !(row.status in PRECEDENCE)) continue;
    const seen = kept.get(row.ref);
    if (!seen) kept.set(row.ref, { ...row, conflict: false });
    else {
      const conflict = seen.conflict || seen.amount !== row.amount || seen.animal !== row.animal;
      const newer = PRECEDENCE[row.status] > PRECEDENCE[seen.status] ? row : seen;
      kept.set(row.ref, { ...newer, amount: Math.min(seen.amount, row.amount), conflict });
    }
  }
  return [...kept.values()].sort((a, b) => (a.ref < b.ref ? -1 : 1));
}

/** Same-size gifts to one animal, many within minutes: what card testing and scripts look like. */
export function findBursts(rows, { gifts, minutes }) {
  const flagged = new Set(), series = new Map();
  for (const row of rows) {
    const key = `${row.animal}|${row.amount}`;
    if (!series.has(key)) series.set(key, []);
    series.get(key).push(row);
  }
  for (const list of series.values()) {
    list.sort((a, b) => time(a.paid_at) - time(b.paid_at));
    for (let start = 0, end = 0; end < list.length; end += 1) {
      while (time(list[end].paid_at) - time(list[start].paid_at) > minutes * MINUTE) start += 1;
      if (end - start + 1 >= gifts) for (let i = start; i <= end; i += 1) flagged.add(list[i].ref);
    }
  }
  return flagged;
}

/**
 * round:    { pool, ratio, payer_cap, animal_cap, hold_days, burst: { gifts, minutes } }
 * slots:    Set of animal ids that hold a matched slot
 * animals:  [{ id, rescuer }]
 * rescuers: [{ id, kind: 'shelter' | 'individual', accounts: [payer ids], receipts }]
 * rows:     [{ ref, animal, payer, amount, fee, status, paid_at, settled_at }]
 * options:  { now, paid: { rescuerId: sen }, reviewed: [ticket refs a person has cleared] }
 */
export function settle(round, slots, animals, rescuers, rows, { now, paid = {}, reviewed = [] }) {
  const owner = new Map(animals.map((a) => [a.id, rescuers.find((r) => r.id === a.rescuer)]));
  const payments = oneRowPerTicket(rows).filter((p) => owner.get(p.animal));
  const live = payments.filter((p) => p.status === 'settled');
  const bursts = findBursts(live, round.burst), cleared = new Set(reviewed);
  const usedByPayer = new Map(), usedByAnimal = new Map();
  let poolLeft = round.pool;

  // First settled, first matched. The ticket breaks ties, so the file's order never matters.
  live.sort((a, b) => time(a.settled_at) - time(b.settled_at) || (a.ref < b.ref ? -1 : 1));
  const gifts = live.map((p) => {
    const rescuer = owner.get(p.animal), wanted = p.amount * round.ratio;
    const payerLeft = round.payer_cap - (usedByPayer.get(p.payer) || 0);
    const animalLeft = round.animal_cap - (usedByAnimal.get(p.animal) || 0);
    let match = 0, why = null;
    if (!slots.has(p.animal)) why = 'no_slot';
    else if (rescuer.accounts.includes(p.payer)) why = 'own_rescuer';
    else {
      match = Math.max(0, Math.min(wanted, payerLeft, animalLeft, poolLeft));
      if (match < wanted) why = poolLeft <= match ? 'pool_empty' : animalLeft <= match ? 'animal_cap' : 'payer_cap';
    }
    usedByPayer.set(p.payer, (usedByPayer.get(p.payer) || 0) + match);
    usedByAnimal.set(p.animal, (usedByAnimal.get(p.animal) || 0) + match);
    poolLeft -= match;
    const clears = new Date(time(p.settled_at) + round.hold_days * DAY).toISOString();
    const review = (bursts.has(p.ref) || p.conflict) && !cleared.has(p.ref);
    const state = review ? 'in_review' : time(clears) <= time(now) ? 'cleared' : 'on_hold';
    return { ref: p.ref, animal: p.animal, rescuer: rescuer.id, amount: p.amount, fee: p.fee || 0, match, why, state, clears };
  });

  const sum = (list, pick) => list.reduce((n, item) => n + pick(item), 0);
  const net = (g) => g.amount - g.fee;
  const payouts = rescuers.map((r) => {
    const mine = gifts.filter((g) => g.rescuer === r.id), ready = mine.filter((g) => g.state === 'cleared');
    const matched = sum(ready, (g) => g.match);
    // A shelter's account is checked once. A private rescuer gets sponsor money against care receipts,
    // so sending yourself a gift through a friend earns nothing.
    const allowed = r.kind === 'shelter' ? matched : Math.min(matched, r.receipts || 0);
    const owed = sum(ready, net) + allowed, already = paid[r.id] || 0;
    return {
      rescuer: r.id, gifts: sum(ready, net), match: allowed, needs_receipts: matched - allowed,
      waiting: sum(mine.filter((g) => g.state !== 'cleared'), (g) => net(g) + g.match),
      paid: already, due: Math.max(0, owed - already), recover: Math.max(0, already - owed),
    };
  });
  const other = payments.filter((p) => p.status !== 'settled')
    .map((p) => ({ ref: p.ref, animal: p.animal, amount: p.amount, fee: 0, match: 0, why: null, state: p.status }));
  return {
    gifts, other, payouts, pool: round.pool, pool_left: poolLeft,
    given: sum(gifts, (g) => g.amount), fees: sum(gifts, (g) => g.fee), matched: sum(gifts, (g) => g.match),
  };
}

// No 0, 1, I, L or O: people read these aloud and copy them by hand.
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', SYMBOLS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-';

/** Two check letters. Any one wrong character changes the total, because 37 symbols fit inside 31 x 31. */
function checkLetters(text) {
  const total = Array.from(text).reduce((n, c) => (n * 37 + SYMBOLS.indexOf(c) + 1) % 961, 0);
  return LETTERS[Math.floor(total / 31)] + LETTERS[total % 31];
}

/** The queue ticket doubles as the payment reference, so the gateway's file says whom a gift is for. */
export function newTicket(animal, random = crypto.getRandomValues(new Uint8Array(6))) {
  const body = `${animal.toUpperCase()}-${Array.from(random, (b) => LETTERS[b % 31]).join('')}`;
  return body + checkLetters(body);
}

export function readTicket(text) {
  const ref = String(text).trim().toUpperCase();
  const ok = /^[A-Z][0-9]{2,5}-[2-9A-HJKMNP-Z]{8}$/.test(ref) && checkLetters(ref.slice(0, -2)) === ref.slice(-2);
  return { ref, animal: ok ? ref.split('-')[0].toLowerCase() : null, ok };
}
