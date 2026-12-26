// The donor's page: the row of chairs, the slip for whoever is selected, and the rest of the queue.
import { store } from './store.js';
import { checkAttempt, LIMITS } from './guard.js';
import { portrait } from './pet.js';
import { seat } from './seat.js';
import { count, day, escape, facts, plural, reasonText, rm } from './format.js';

let chosen = null, amount = 2500, openedAt = 0, ticket = null, asked = false;
const $ = (id) => document.getElementById(id);

const NO_MATCH = {
  no_slot: () => 'No match on this seat this week, so the sponsor adds nothing.',
  payer_cap: () => `The sponsor doubles the first ${rm(store.round.payer_cap)} from each person this week.`,
  animal_cap: (pet, match) => `The sponsor adds up to ${rm(store.round.animal_cap)} per animal this week, and ${escape(pet.listing.name)} ${match ? 'is close to' : 'has reached'} that.`,
  pool_empty: () => 'The sponsor’s money for this week is nearly used up.',
  own_rescuer: () => 'A rescuer’s own gift is not matched.',
};
const WAIT = {
  failures: 'Several payments failed in a row. Wait ten minutes, or try another bank or card.',
  attempts: 'That is a lot of gifts in ten minutes. Wait a little, then carry on.',
  automated: 'This looks automated, so the payment page was not opened.',
};

/** In live use: the gateway's own payment page, with the ticket as its reference. */
export function payUrl(round, ref, sen) {
  const link = round.payment_links?.[sen];
  if (!link) return null;
  const url = new URL(link);
  url.searchParams.set('client_reference_id', ref);
  return url.href;
}

export function show(main, id) {
  if (id && store.byId.has(id) && id !== chosen) { chosen = id; ticket = null; }
  chosen ||= store.queue.find((q) => !store.home.has(q.id)).id;
  const holders = store.queue.filter((q) => q.slot), rest = store.queue.filter((q) => !q.slot);
  main.innerHTML = `
    <section class="room">
      <div class="wrap room-head">
        <div><h1>The longest wait goes first</h1>
          <p>A model looks for the animals likely to wait longest for a home. ${count(holders.length)} of them sit here this week, and a sponsor doubles what you give them, up to ${rm(store.round.payer_cap)} a person.</p></div>
        <p class="board"><span>Sponsor’s match left this week</span><strong id="left"></strong></p>
      </div>
      <div class="wrap"><div class="seats" role="group" aria-label="Animals with a matched seat this week">${holders.map((q) => `
        <button class="seat" type="button" data-id="${q.id}"><b>${escape(q.listing.name)}</b><span class="unseen"> seat ${q.place}. ${store.home.has(q.id) ? 'Went home' : facts(q.listing)}</span>${seat(store.home.has(q.id) ? null : q.listing, q.place)}</button>`).join('')}
      </div></div>
    </section>
    <section class="floor" aria-label="Your gift"><div class="wrap" id="slip"></div></section>
    <section class="band"><div class="wrap">
      <h2>Next in line</h2>
      <p class="soft">No match this week. A gift still reaches them, less the payment fee.</p>
      <ul class="next">${rest.map((q) => `
        <li><span class="n">${q.place}</span><div class="face">${portrait(q.listing)}</div>
          <div><h3>${escape(q.listing.name)}</h3><p class="soft">${facts(q.listing)}. ${escape(q.need)}.</p></div>
          ${store.home.has(q.id) ? '<strong>Went home</strong>' : `<button class="button plain small" type="button" data-id="${q.id}">Give<span class="unseen"> to ${escape(q.listing.name)}</span></button>`}</li>`).join('')}
      </ul></div></section>
    <section class="band sponsor"><div class="wrap">
      <div><h2>Sponsors pay only for gifts that arrive</h2><a class="button" href="#ledger">Open the ledger</a></div>
      <div><p>A company sets aside a sum for the week. It is spent when a gift settles in the bank, never when someone clicks. A refund puts the money back, and whatever is left at the end stays with the sponsor.</p>
        <p>The ledger lists every matched ringgit against a ticket number, which is the sponsor’s proof and yours.</p></div>
    </div></section>`;
  main.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.id, !b.classList.contains('seat'))));
  const row = main.querySelector('.seats');
  row.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], all = [...row.children], at = all.indexOf(document.activeElement);
    if (!step || at < 0) return;
    e.preventDefault();
    const next = all[(at + step + all.length) % all.length];
    next.focus();
    pick(next.dataset.id);
  });
  refresh();
  if (id) requestAnimationFrame(() => (store.slots.has(id) ? centre(id) : $('slip').scrollIntoView({ block: 'start' })));
}

const centre = (id) => {
  const row = document.querySelector('.seats'), it = row?.querySelector(`[data-id="${id}"]`);
  if (it && row.scrollWidth > row.clientWidth) row.scrollTo({ left: it.offsetLeft - (row.clientWidth - it.clientWidth) / 2, behavior: 'smooth' });
};

function pick(id, scroll) {
  if (id !== chosen) ticket = null;
  chosen = id;
  asked = false;
  refresh();
  centre(id);
  if (scroll) $('slip').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function refresh() {
  const pet = store.queue.find((q) => q.id === chosen), rescuer = store.rescuers.find((r) => r.id === pet.rescuer);
  document.querySelectorAll('.seat').forEach((s) => s.setAttribute('aria-pressed', s.dataset.id === chosen));
  $('left').textContent = rm(store.promised().pool_left);
  $('slip').innerHTML = `<div class="slip">
    <div class="who">
      <h2>${escape(pet.listing.name)} <span>${pet.slot ? `seat ${pet.place}` : `number ${pet.place} in line`}</span></h2>
      <p>${facts(pet.listing)}, ${escape(rescuer.town)}.</p>
      <p>${escape(pet.listing.description)}</p>
      <dl><dt>Your gift pays for</dt><dd>${escape(pet.need)}</dd>
        <dt>Cared for by</dt><dd>${escape(rescuer.name)}${rescuer.kind === 'individual' ? ', private rescuer' : ''}</dd>
        ${pet.slot && pet.reasons.length ? `<dt>Moved up by</dt><dd>${pet.reasons.map((r) => escape(reasonText(r, pet.listing))).join(', ')}</dd>` : ''}</dl>
    </div>${ticket ? receipt(pet) : store.home.has(pet.id) ? wentHome(pet, rescuer) : form(pet)}</div>`;
  if (ticket) $('again').addEventListener('click', () => { ticket = null; refresh(); });
  else if (!store.home.has(pet.id)) wire(pet);
}

function form(pet) {
  const { gifts } = store.round, other = !store.live && !gifts.includes(amount);
  if (store.live && !gifts.includes(amount)) amount = gifts[0];
  return `<form id="gift" novalidate><fieldset><legend>How much would you like to give?</legend>
      <div class="amounts">${gifts.map((g) => `<label><input type="radio" name="amount" value="${g}" ${g === amount ? 'checked' : ''}><span>${rm(g)}</span></label>`).join('')}
        ${store.live ? '' : `<label class="other"><span class="unseen">Another amount in ringgit</span><input type="text" id="other" inputmode="decimal" autocomplete="off" placeholder="Other RM" value="${other && amount ? amount / 100 : ''}"></label>`}</div></fieldset>
      <label class="trap" aria-hidden="true">Leave this empty<input type="text" id="company" tabindex="-1" autocomplete="off"></label>
      <div id="sum"></div><p class="warn" id="warn" role="alert" hidden></p>
      <button class="button" id="go"></button></form>`;
}

const wentHome = (pet, rescuer) => `<div class="ticket"><h3>${escape(pet.listing.name)} went home</h3>
    <p>No more gifts are needed here. Gifts that already arrived stay with ${escape(rescuer.name)} for the care given.</p><p>Pick anyone else in the line.</p></div>`;

function wire(pet) {
  openedAt ||= Date.now();
  const update = () => {
    const valid = Number.isInteger(amount) && amount >= LIMITS.min && amount <= LIMITS.max;
    $('go').textContent = valid ? `Give ${rm(amount)}` : 'Give';
    $('warn').hidden = true;
    if (!valid) { $('sum').innerHTML = `<p class="total soft">Gifts can be ${rm(LIMITS.min)} to ${rm(LIMITS.max)}.</p>`; return; }
    const { match, why } = store.preview(pet.id, amount), fee = store.fee(amount), name = escape(pet.listing.name);
    $('sum').innerHTML = `<div class="sum" aria-hidden="true"><div style="--n:${amount}">${rm(amount)}<small>from you</small></div>${match ? `<div style="--n:${match}">${rm(match)}<small>from the sponsor</small></div>` : ''}</div>
      <div class="total"><p><strong>${rm(amount + match - fee)} for ${name}</strong></p>
      <p class="soft">After a payment fee of ${rm(fee)}.${why ? ` ${NO_MATCH[why](pet, match)}` : ''}</p></div>`;
  };
  $('gift').addEventListener('input', (e) => {
    asked = false;
    if (e.target.name === 'amount') { amount = Number(e.target.value); if ($('other')) $('other').value = ''; }
    if (e.target.id === 'other') {
      const text = e.target.value.trim().replace(/^rm\s*/i, '').replace(/,/g, '');
      amount = /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : 0;
      document.querySelectorAll('[name=amount]').forEach((r) => { r.checked = Number(r.value) === amount; });
    }
    update();
  });
  $('gift').addEventListener('submit', (e) => {
    e.preventDefault();
    const verdict = checkAttempt({ amount, openedAt: asked ? 0 : openedAt, now: Date.now(), trap: $('company').value }, store.attempts);
    const stop = verdict.action === 'fix' ? `Enter an amount from ${rm(LIMITS.min)} to ${rm(LIMITS.max)}.`
      : verdict.action === 'wait' ? WAIT[verdict.reason] : verdict.action === 'confirm' ? 'That was quick. Press the button again to confirm.' : null;
    asked = verdict.action === 'confirm';
    $('warn').textContent = stop || '';
    $('warn').hidden = !stop;
    if (stop) return;
    if (!store.live) { pay(pet); return; }
    const gift = store.give(pet.id, amount);
    location.assign(payUrl(store.round, gift.ref, amount));
  });
  update();
}

/** Stands in for the gateway's page. It never asks for card or bank details. */
function pay(pet) {
  const box = document.createElement('dialog');
  box.setAttribute('aria-labelledby', 'pay-title');
  box.innerHTML = `<div><h2 id="pay-title">Sandbox payment page</h2>
    <p>In live use, your bank or card page opens here. This copy never asks for card or bank details, and no money moves.</p>
    <button class="button" value="paid">Approve ${rm(amount)}</button>
    <button class="button plain" value="failed">Make the payment fail</button>
    <button class="link" value="">Go back without paying</button></div>`;
  box.addEventListener('click', (e) => { if (e.target.matches('button')) box.close(e.target.value); });
  box.addEventListener('close', () => {
    const outcome = box.returnValue;
    box.remove();
    if (!outcome) return;
    store.attempts.push({ at: Date.now(), failed: outcome === 'failed' });
    const promised = store.preview(pet.id, amount), gift = store.give(pet.id, amount, { outcome });
    if (outcome === 'failed') {
      refresh();
      $('warn').textContent = 'The payment did not go through. Nothing was charged, and the sponsor’s match is still there.';
      $('warn').hidden = false;
      $('go').focus();
    } else {
      ticket = { ...gift, match: promised.match };
      refresh();
      document.querySelector('.ticket').focus();
      say(`Sandbox gift made. Your ticket is ${gift.ref}.`);
    }
  });
  document.body.append(box);
  box.showModal();
}

function receipt(pet) {
  const DAY = 86_400_000, paid = Date.parse(ticket.paid_at), clears = paid + (1 + store.round.hold_days) * DAY;
  return `<div class="ticket print" tabindex="-1">
    <p class="soft">Sandbox ticket. This is not a receipt.</p>
    <p class="ref">${ticket.ref}</p>
    <p>${rm(ticket.amount)} from you${ticket.match ? ` and ${rm(ticket.match)} from the sponsor` : ''} for ${escape(pet.listing.name)}.</p>
    <ol class="steps"><li class="done"><span>Paid ${day(paid)}</span></li>
      <li><span>Settled in the bank ${day(paid + DAY)}</span></li>
      <li><span>Paid out from ${day(clears)}, after ${plural(store.round.hold_days, 'day')} for refunds and checks</span></li></ol>
    <a class="button" href="#ledger-${ticket.ref}">Follow it in the ledger</a>
    <button class="link" type="button" id="again">Give again</button></div>`;
}

const say = (text) => { $('say').textContent = text; };
