// How the queue is decided, how well that works, what it costs, and what is still pretend.
import { store } from './store.js';
import { loadScorer, loadOnnx, loadParityCases } from './model.js';
import { count, escape, rm } from './format.js';

let card = null;
const $ = (id) => document.getElementById(id);
const pct = (v, d = 0) => `${(100 * v).toFixed(d)}%`;

export async function show(main) {
  card ||= await (await fetch(new URL('../model/model_card.json', import.meta.url))).json();
  if (location.hash !== '#method') return;
  const m = card.metrics, r = store.round, single = m?.groups.find((g) => g.group === 'rescuer with one listing');
  main.innerHTML = `
    <section class="head"><div class="wrap"><h1>How the line is decided</h1>
      <p>One question, asked of every listing: will this animal end up in the slowest adoption group? The ${count(r.slots).toLowerCase()} with the highest chance get a matched seat, with ${count(r.rescuer_cap).toLowerCase()} at most from any one rescuer.</p></div></section>
    <section class="band"><div class="wrap two">
      <div><h2>Why the advert does not count</h2><p>Photos, text and fee do say something about how long an animal waits. They are also easy to spoil on purpose. If they moved match money, the worst advert would earn the most. So the place in line is worked out as if every animal had the same typical advert.</p></div>
      <div><h2>How it is tested</h2><p>Each rescuer’s animals are kept together: the model is graded only on rescuers it has never seen (GroupKFold on RescuerID). Otherwise it would learn to recognise a rescuer’s style and look far better than it is.</p></div>
    </div></section>
    <section class="band bench"><div class="wrap"><h2>Results</h2>${m ? results(m) : pending()}
      <div style="margin-top:26px"><h3>Does this browser agree with Python?</h3><p style="margin-top:8px">Runs made-up listings, with emoji, Chinese text and absurd numbers, through both readers of the model and compares them with the training code. Downloads about 15 MB.</p>
        <button class="button small" id="test" style="margin-top:14px">Run the self-test</button><p id="tested" role="status" style="margin-top:12px"></p></div></div></section>
    <section class="band"><div class="wrap"><h2>What it costs, next to what it raises</h2><p>Per 1,000 people a month. Move the sliders to your own guess: nobody has measured these for Tunggu yet.</p>
      <div class="cost"><div id="sliders"></div><div id="outcome" role="status"></div></div></div></section>
    <section class="band bench"><div class="wrap two">
      <div><h2>Working today</h2><ul class="plainlist"><li>The model, its line-up and the reasons, all worked out on your device</li><li>Every money rule: limits, holds, refunds, reviews, receipts and payouts</li><li>The nightly tool that reads a payment gateway’s settlement file</li><li>The card that other websites can embed</li></ul></div>
      <div><h2>Still pretend</h2><ul class="plainlist"><li>The payment page. No gateway account is connected</li><li>The sponsor and the ${rm(r.pool)} pool</li><li>The animals, shelters and rescuers</li><li>Bank transfers to shelters. The tool prepares the list; a person sends the money</li></ul></div>
    </div></section>
    <section class="band"><div class="wrap"><h2>Limits worth knowing</h2><ul class="plainlist">
      <li>A high chance of waiting is not proof of need, and the reasons shown are not causes.</li>
${single ? `      <li>It is too low for people who list a single animal: it expected ${pct(single.predicted)} of those animals to wait longest, and ${pct(single.observed)} did.</li>` : ''}
      <li>It trusts the facts it is given. Someone has to check age and vet care before a payout.</li>
      <li>The training listings carry no date, so the model cannot tell whether habits have changed since they were collected.</li>
      <li>Nothing here predicts how much people will give. That needs a pilot.</li>
      <li>Donors never see an animal’s score, because a public “hard to adopt” label could become true.</li></ul></div></section>`;
  sliders();
  $('test').addEventListener('click', test);
}

const pending = () => `<p style="margin-top:10px"><strong>None yet, and none claimed.</strong> This copy of the model learned from made-up listings. The Kaggle notebook trains it on the real ones and writes the scores that belong here.</p>`;

function results(m) {
  const t = m.models.trees_frozen, week = m.week.hits, best = Math.max(...Object.values(week).map((w) => w.hits));
  const names = { base_rate: 'Same guess for everyone', age_only: 'Age alone', logistic: 'Logistic regression', trees: 'Trees, advert included', trees_frozen: 'Trees, advert held typical (used here)' };
  return `<p style="margin-top:10px">Measured on ${m.rows.toLocaleString('en')} listings from ${m.rescuers.toLocaleString('en')} rescuers, always on rescuers the model had not seen. ${pct(m.base_rate, 1)} were in the slowest group.</p>
    <div class="scroll"><table class="stack"><thead><tr><th>Model</th><th class="num">Ranking (AUC)</th><th class="num">Error (Brier)</th><th class="num">Largest gap in ten groups</th></tr></thead><tbody>${Object.entries(names).map(([k, label]) => `
      <tr><td data-l="Model">${label}</td><td data-l="AUC" class="num">${m.models[k].auc.toFixed(3)}${m.models[k].auc_interval ? ` (${m.models[k].auc_interval.map((v) => v.toFixed(3)).join(' to ')})` : ''}</td><td data-l="Brier" class="num">${m.models[k].brier.toFixed(3)}</td><td data-l="Largest gap" class="num">${m.models[k].largest_decile_gap.toFixed(3)}</td></tr>`).join('')}</tbody></table></div>
    <h3 style="margin-top:28px">Of ${m.week.slots} matched seats, how many go to animals that really waited longest</h3>
    <ul class="reasons" style="max-width:820px">${Object.entries(week).sort((a, b) => b[1].hits - a[1].hits).map(([k, w]) => `<li style="grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) 3.2em"><span>${escape(k[0].toUpperCase() + k.slice(1))}</span><span aria-hidden="true" style="display:block;height:18px;border-radius:0 4px 4px 0;width:${(100 * w.hits / best).toFixed(1)}%;background:var(${k === 'trees, advert frozen' ? '--go' : '--wall-deep'})"></span><b>${w.hits.toFixed(1)}</b></li>`).join('')}</ul>
    <h3 style="margin-top:28px">When it says a number, is it right?</h3>
    <p style="margin-top:8px">Ten equal groups, from lowest to highest estimate. The largest gap is ${(100 * t.largest_decile_gap).toFixed(1)} points.</p>
    <div class="scroll"><table><thead><tr><th>Group</th>${m.reliability.trees_frozen.map((_, i) => `<th class="num">${i + 1}</th>`).join('')}</tr></thead><tbody>
      <tr><td>Said</td>${m.reliability.trees_frozen.map((b) => `<td class="num">${pct(b.predicted)}</td>`).join('')}</tr><tr><td>Happened</td>${m.reliability.trees_frozen.map((b) => `<td class="num">${pct(b.observed)}</td>`).join('')}</tr></tbody></table></div>`;
}

async function test() {
  const out = $('tested'), button = $('test');
  button.disabled = true;
  out.textContent = 'Running the small reader.';
  try {
    const cases = await loadParityCases(), small = await loadScorer(), one = await small.check(cases);
    let shown = 0;
    out.textContent = `Small reader: ${one.matched} of ${one.cases} match. Loading ONNX Runtime Web.`;
    const big = await loadOnnx(small.card, (bytes) => { const mb = Math.floor(bytes / 1e6); if (mb !== shown) { shown = mb; out.textContent = `Small reader: ${one.matched} of ${one.cases} match. ONNX Runtime Web: ${mb} MB loaded.`; } });
    const two = await big.check(cases);
    out.innerHTML = `<strong>Small reader: ${one.matched} of ${one.cases} match. ONNX Runtime Web: ${two.matched} of ${two.cases} match.</strong> Largest difference ${Math.max(one.largest, two.largest).toFixed(7)}. Model ${escape(small.card.model_id)}.`;
  } catch (error) {
    out.textContent = `${out.textContent} ONNX Runtime Web did not finish (${error.message}). The site carries on with the small reader.`;
  }
  button.disabled = false;
}

function sliders() {
  const c = store.costs, range = (id, label, min, max, step, value) => `<div class="range"><div><label for="${id}">${label}</label><b id="${id}-v"></b></div><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></div>`;
  $('sliders').innerHTML = `${range('donors', 'People who give, per 1,000', c.donors_per_1000.low, c.donors_per_1000.high, 0.5, c.donors_per_1000.low)}
    ${range('gift', 'Average gift', c.gift_rm.low, c.gift_rm.high, 5, c.gift_rm.start)}
    <div class="range"><label for="host">Hosting and inference</label><select id="host" style="min-height:48px;padding:8px 12px;border:2px solid var(--line);border-radius:10px;background:var(--paper)">${c.hosting_usd_per_1000.map((h, i) => `<option value="${h.value}" ${i === 1 ? 'selected' : ''}>${h.label}: $${h.value}</option>`).join('')}</select></div>`;
  const update = () => {
    const donors = Number($('donors').value), gift = Number($('gift').value), host = Number($('host').value) * c.ringgit_per_dollar.value;
    const given = donors * gift, fee = store.round.fee, fees = given * fee.percent / 100 + donors * fee.fixed / 100, left = given - fees - host;
    const money = (v) => `RM ${v.toFixed(2)}`;
    $('donors-v').textContent = donors;
    $('gift-v').textContent = `RM ${gift}`;
    $('outcome').innerHTML = `<output>${money(left)} left</output><p>${pct(left / given, 1)} of ${money(given)} given, before any match.</p>
      <div class="scroll"><table><tbody><tr><td>Payment fees</td><td class="num">${money(fees)}</td></tr><tr><td>Hosting and inference</td><td class="num">${money(host)}</td></tr></tbody></table></div>
      <p class="soft" style="margin-top:12px;font-size:.95rem">Fee of ${fee.percent}% plus ${rm(fee.fixed)}: <a href="${fee.link}" rel="noopener">${escape(fee.from)}</a>. Rate of RM ${c.ringgit_per_dollar.value} per dollar: <a href="${escape(c.ringgit_per_dollar.link)}" rel="noopener">${escape(c.ringgit_per_dollar.from)}</a>.</p>`;
  };
  ['donors', 'gift', 'host'].forEach((id) => $(id).addEventListener('input', update));
  update();
}
