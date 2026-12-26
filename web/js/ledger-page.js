// The public ledger, and a test bench that lets anyone push the money rules around.
import { store, YOU } from './store.js';
import { readTicket } from './ledger.js';
import { day, escape, fullDay, plural, rm } from './format.js';

const STATE = {
  pending: () => 'Paid, not settled yet', failed: () => 'Payment failed', refunded: () => 'Refunded',
  on_hold: (g) => `Settled, clears ${day(g.clears)}`, cleared: () => 'Cleared for payout', in_review: () => 'Waiting for a person to check',
};
const WHY = { no_slot: 'no matched seat', own_rescuer: 'rescuer’s own gift', payer_cap: 'over the per-person limit', animal_cap: 'animal’s limit reached', pool_empty: 'pool used up' };
let found = null, note = '';

export function show(main, ref) {
  if (ref) found = readTicket(ref);
  const book = store.ledger(), sum = (state) => book.gifts.filter((g) => g.state === state).reduce((n, g) => n + g.match, 0);
  const parts = [['Cleared', sum('cleared'), '--go'], ['On hold', sum('on_hold'), '--mark'], ['In review', sum('in_review'), '--wall-deep'], ['Left in the pool', book.pool_left, '--line']];
  const mine = new Set(store.gifts.filter((g) => g.payer === YOU).map((g) => g.ref));
  const rows = [...book.gifts, ...book.other];
  if (!store.live) rows.sort((a, b) => paidAt(b.ref) - paidAt(a.ref));
  const name = (id) => escape(store.byId.get(id).listing.name), due = book.payouts.filter((p) => p.gifts || p.match || p.waiting || p.needs_receipts || p.recover);
  main.innerHTML = `
    <section class="head"><div class="wrap"><h1>${rm(book.given)} given, ${rm(book.matched)} matched</h1>
      <p>Every gift is listed by its ticket, without names. Money moves only when the bank reports a gift as settled.</p></div></section>
    <section class="band"><div class="wrap">
      <h2>This week’s match pool: ${rm(book.pool)}</h2>
      <div class="pool" role="img" aria-label="${parts.map(([label, n]) => `${label} ${rm(n)}`).join(', ')}">${parts.map(([, n, c]) => `<i style="--n:${n};background:var(${c})"></i>`).join('')}</div>
      <div class="key">${parts.map(([label, n, c]) => `<span style="--c:var(${c})">${label} ${rm(n)}</span>`).join('')}</div>
    </div></section>
    ${store.live ? '' : `<section class="band bench"><div class="wrap">
      <h2>Test bench</h2>
      <p>The sandbox clock says ${fullDay(store.clock)}. Move it, or try to cheat, and watch the ledger answer.</p>
      <div class="tools">
        <button class="button small" data-do="day">Skip a day</button><button class="button small" data-do="week">Skip a week</button>
        <button class="button plain small" data-do="refund">Refund a gift</button>
        <button class="button plain small" data-do="script">A script sends 6 gifts</button>
        <button class="button plain small" data-do="self">A rescuer gifts their own animal</button>
        <button class="button plain small" data-do="friend">A rescuer’s friend gives</button>
        <button class="button plain small" data-do="home">An animal finds a home</button>
        ${book.gifts.some((g) => g.state === 'in_review') ? '<button class="button plain small" data-do="review">Approve the held gifts</button>' : ''}
        <button class="link" data-do="reset">Start over</button></div>
      <p id="note" role="status" ${note ? 'style="margin-top:14px;font-weight:600"' : ''}>${note}</p>
    </div></section>`}
    <section class="band"><div class="wrap">
      <h2>Gifts</h2>
      <form class="find" id="find"><p class="field"><label for="ticket">Find a ticket</label><input id="ticket" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="A04-57D4NACU" value="${found ? escape(found.ref) : ''}"></p><button class="button small">Find</button></form>
      <p id="found" role="status" style="margin-top:12px">${lookup(rows)}</p>
      <div class="scroll"><table class="stack gifts"><thead><tr><th>Ticket</th><th>For</th><th class="num">Gift</th><th class="num">Match</th><th>Status</th></tr></thead><tbody>${rows.map((g) => `
        <tr class="${mine.has(g.ref) || g.ref === found?.ref ? 'yours' : ''}"><td data-l="Ticket">${g.ref}</td><td data-l="For">${name(g.animal)}</td><td data-l="Gift" class="num">${rm(g.amount)}</td>
        <td data-l="Match" class="num">${g.state in { pending: 1, failed: 1, refunded: 1 } ? '' : rm(g.match)}</td><td data-l="Status">${STATE[g.state](g)}${g.why ? `<span class="soft"> (${WHY[g.why]})</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
    </div></section>
    <section class="band" style="padding-top:0"><div class="wrap">
      <h2>Owed to shelters and rescuers</h2>
      <p class="soft">Gifts are shown after payment fees of ${rm(book.fees)} in total. A private rescuer’s match is released against receipts for food or vet care.</p>
      <div class="scroll"><table class="stack"><thead><tr><th>Who</th><th class="num">Pay now</th><th class="num">Still on hold</th><th class="num">Match awaiting receipts</th><th class="num">To recover</th></tr></thead><tbody>${due.map((p) => `
        <tr><td data-l="Who">${escape(store.rescuers.find((r) => r.id === p.rescuer).name)}</td><td data-l="Pay now" class="num"><strong>${rm(p.due)}</strong></td><td data-l="On hold" class="num">${rm(p.waiting)}</td><td data-l="Awaiting receipts" class="num">${rm(p.needs_receipts)}</td><td data-l="To recover" class="num">${rm(p.recover)}</td></tr>`).join('')}</tbody></table></div>
    </div></section>`;
  main.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => {
    note = actions[b.dataset.do]();
    store.save();
    const at = scrollY;
    show(main);
    scrollTo({ top: at, behavior: 'instant' });
    main.querySelector(`[data-do="${b.dataset.do}"]`)?.focus({ preventScroll: true });
  }));
  document.getElementById('find').addEventListener('submit', (e) => {
    e.preventDefault();
    found = readTicket(document.getElementById('ticket').value);
    show(main);
    document.getElementById('found').scrollIntoView({ block: 'center' });
  });
  if (ref) document.getElementById('found').scrollIntoView({ block: 'center' });
}

const paidAt = (ref) => Date.parse([...store.sample, ...store.gifts].find((g) => g.ref === ref).paid_at);

function lookup(rows) {
  if (!found) return '';
  if (!found.ok) return 'That is not a ticket number. Check each letter: tickets never use 0, 1, I, L or O after the dash.';
  const g = rows.find((r) => r.ref === found.ref);
  if (!g) return 'That ticket is not in this ledger yet. A new payment can take a day to appear.';
  return `<strong>${g.ref}</strong>: ${rm(g.amount)} for ${escape(store.byId.get(g.animal).listing.name)}. ${STATE[g.state](g)}.`;
}

const owner = (pet) => store.rescuers.find((r) => r.id === pet.rescuer);
/** A seat holder to play with: a private rescuer's animal if there is one, and with match left if possible. */
function target(kind) {
  const seated = store.queue.filter((q) => q.slot && !store.home.has(q.id)), same = seated.filter((q) => owner(q).kind === kind);
  const list = same.length ? same : seated.length ? seated : store.queue;
  return list.find((q) => store.preview(q.id, 5000).match === 5000) || list[0];
}

const actions = {
  day: () => { store.skip(1); return ''; },
  week: () => { store.skip(7); return ''; },
  refund: () => {
    const gift = store.gifts.findLast((g) => g.outcome === 'paid');
    if (!gift) return 'There is no sandbox gift to refund yet. Give one first.';
    gift.outcome = 'refunded';
    return `${gift.ref} was refunded. Its match went back to the pool, and anything already paid out is recovered from the next payout.`;
  },
  script: () => {
    const pet = target('shelter');
    for (let i = 0; i < 6; i += 1) store.give(pet.id, 500, { payer: `script-${store.gifts.length}`, minutesAgo: 6 - i });
    store.skip(1);
    return `Six gifts of ${rm(500)} reached ${escape(pet.listing.name)} within six minutes. They stay on hold until a person approves them.`;
  },
  self: () => {
    const pet = target('individual');
    store.give(pet.id, 5000, { payer: owner(pet).accounts[0] });
    store.skip(1);
    return `${escape(owner(pet).name)} gave ${rm(5000)} to ${escape(pet.listing.name)}, their own animal. The sponsor added nothing.`;
  },
  friend: () => {
    const pet = target('individual'), gift = store.give(pet.id, 5000, { payer: `friend-${store.gifts.length}` });
    store.skip(8);
    const { match } = store.ledger().gifts.find((g) => g.ref === gift.ref), who = `A friend gave ${rm(5000)} on behalf of ${escape(owner(pet).name)}`;
    if (!match) return `${who}. The limits were already reached, so the sponsor added nothing.`;
    return owner(pet).kind === 'shelter' ? `${who}. The ${rm(match)} match goes to an account that was checked, and the limits keep it small.`
      : `${who}. The ${rm(match)} match is reserved, but paid only against receipts for food or vet care, so there is nothing to gain.`;
  },
  home: () => {
    const pet = store.queue.find((q) => q.slot && !store.home.has(q.id));
    if (!pet) return 'Every matched seat is empty. That is the best kind of problem.';
    store.home.add(pet.id);
    return `${escape(pet.listing.name)} went home. The chair on the Give page is empty now, and no more gifts can be made there.`;
  },
  review: () => {
    const held = store.ledger().gifts.filter((g) => g.state === 'in_review').map((g) => g.ref);
    store.reviewed.push(...held);
    return `${plural(held.length, 'gift')} approved. They follow the normal hold from here.`;
  },
  reset: () => { store.reset(null); found = null; return 'The sandbox is back to where it started.'; },
};
