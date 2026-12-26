// Drives the real site in Chromium: gifts, failures, cheats, scoring, broken networks, small screens.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from '../../tools/serve.mjs';
import { settle } from '../../web/js/ledger.js';
import { rm } from '../../web/js/format.js';

let server, browser, base;
const web = async (path) => JSON.parse(await readFile(new URL(`../../web/${path}.json`, import.meta.url), 'utf8'));
const [cases, animals, rescuers, round, { queue }, sample] = await Promise.all(
  ['model/parity', 'data/animals', 'data/rescuers', 'data/round', 'data/queue', 'data/payments'].map(web));

// Nothing below assumes who is in line: the real model will seat other animals.
const seats = queue.filter((q) => q.slot).map((q) => q.id), rest = queue.filter((q) => !q.slot).map((q) => q.id);
const pet = (id) => animals.find((a) => a.id === id), name = (id) => pet(id).listing.name, owner = (id) => rescuers.find((r) => r.id === pet(id).rescuer);
const start = settle(round, new Set(seats), animals, rescuers, sample, { now: round.clock });
const matched = (id) => start.gifts.filter((g) => g.animal === id).reduce((n, g) => n + g.match, 0);
const open = seats.find((id) => matched(id) + 5000 <= round.animal_cap), known = sample.find((g) => g.status === 'settled');
const axe = await readFile(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

before(async () => { server = await serve(0); base = `http://127.0.0.1:${server.address().port}/`; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

/** A fresh visitor. Any page error or failed request fails the test unless it is expected. */
async function visit(hash = '', { expectErrors = false, setup, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options }), page = await context.newPage();
  const requests = [], errors = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await setup?.(page, context);
  await page.goto(base + hash);
  await page.waitForSelector('main h1');
  return { page, requests, errors, done: async () => { await context.close(); if (!expectErrors) assert.deepEqual(errors, []); } };
}
const give = async (page, { seat, rm = '50', outcome = 'Approve' } = {}) => {
  if (seat) await page.click(`.seat[data-id=${seat}]`);
  await page.check(`[name=amount][value="${Number(rm) * 100}"]`);
  await page.click('#go');
  if (!(await page.locator('dialog').count())) await page.click('#go');       // "That was quick" asks once more
  await page.locator('dialog button', { hasText: outcome }).click();
  await page.waitForSelector('dialog', { state: 'detached' });
};

test('a donor never downloads the model, the runtime or anything from another site', async () => {
  const { page, requests, done } = await visit();
  await page.waitForLoadState('networkidle');
  assert.ok(requests.every((u) => u.startsWith(base)), 'only our own files');
  assert.deepEqual(requests.filter((u) => /model\/|vendor\//.test(u)), []);
  assert.equal(await page.locator('.seat').count(), seats.length);
  assert.equal(await page.locator('.next li').count(), rest.length);
  await done();
});

test('a gift gets a ticket and moves through the ledger as days pass', async () => {
  const { page, done } = await visit();
  assert.equal(await page.textContent('#left'), rm(start.pool_left));
  await give(page, { seat: open });
  const ref = await page.textContent('.ticket .ref');
  assert.match(ref, new RegExp(`^${open.toUpperCase()}-[2-9A-HJKMNP-Z]{8}$`));
  assert.ok((await page.textContent('.ticket')).includes(`RM 50 from you and RM 50 from the sponsor for ${name(open)}.`));
  assert.equal(await page.textContent('#left'), rm(start.pool_left - 5000));
  await page.click('.ticket a.button');
  await page.waitForSelector('#found strong');
  assert.match(await page.textContent('#found'), /Paid, not settled yet/);
  await page.click('[data-do=day]');
  assert.match(await page.textContent('#found'), /Settled, clears Tue 12 Jan/);
  await page.click('[data-do=week]');
  assert.match(await page.textContent('#found'), /Cleared for payout/);
  await page.reload();
  await page.waitForSelector('table');
  assert.ok((await page.textContent('table')).includes(ref), 'the visit survives a reload');
  await done();
});

test('a failed payment takes nothing from the pool', async () => {
  const { page, done } = await visit();
  await give(page, { seat: open, outcome: 'fail' });
  assert.match(await page.textContent('#warn'), /did not go through/);
  assert.equal(await page.textContent('#left'), rm(start.pool_left));
  await done();
});

test('going back from the payment page leaves no trace', async () => {
  const { page, done } = await visit();
  await page.click('#go');
  await page.click('#go');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog', { state: 'detached' });
  assert.equal(await page.locator('#gift').count(), 1);
  await page.goto(`${base}#ledger`);
  await page.waitForSelector('tbody tr');
  assert.equal(await page.locator('.gifts tbody tr').count(), sample.length);
  await done();
});

test('odd amounts are refused or read correctly', async () => {
  const { page, done } = await visit();
  for (const [typed, shown] of [['30', 'Give RM 30'], ['RM 12.50', 'Give RM 12.50'], ['1,000', 'Give RM 1,000'], ['4.99', 'Give'], ['12.345', 'Give'],
    ['1e3', 'Give'], ['-5', 'Give'], ['abc', 'Give'], ['', 'Give'], ['5000.01', 'Give'], ['99999999999999999999', 'Give']]) {
    await page.fill('#other', typed);
    assert.equal(await page.textContent('#go'), shown, typed);
  }
  await page.fill('#other', '3');
  await page.click('#go');
  assert.match(await page.textContent('#warn'), /from RM 5 to RM 5,000/);
  assert.equal(await page.locator('dialog').count(), 0);
  await done();
});

test('the sponsor’s limit per person is explained before paying', async () => {
  const { page, done } = await visit();
  await page.click(`.seat[data-id=${open}]`);
  await page.fill('#other', '80');
  assert.ok((await page.textContent('#sum')).includes(`RM 126.60 for ${name(open)}`), '80 + 50 less a fee of 3.40');
  assert.match(await page.textContent('#sum'), /first RM 50 from each person/);
  await page.click(`.next [data-id=${rest[0]}]`);
  assert.match(await page.textContent('#sum'), /No match on this seat/);
  await done();
});

test('rapid repeat gifts and automated forms are stopped', async () => {
  const { page, done } = await visit();
  for (let i = 0; i < 5; i += 1) { await give(page, { rm: '10' }); await page.click('#again'); }
  await page.click('#go');
  if (/quick/.test(await page.textContent('#warn'))) await page.click('#go');
  assert.match(await page.textContent('#warn'), /a lot of gifts/);
  await done();
  const second = await visit();
  await second.page.evaluate(() => { document.getElementById('company').value = 'Bot Ltd'; });
  await second.page.click('#go');
  assert.match(await second.page.textContent('#warn'), /looks automated/);
  await second.done();
});

test('the test bench shows each cheat earning nothing', async () => {
  const { page, done } = await visit('#ledger');
  const total = async () => Number(/([\d,.]+) matched/.exec(await page.textContent('h1'))[1].replace(/,/g, ''));
  const before = await total();
  await page.click('[data-do=self]');
  assert.match(await page.textContent('#note'), /The sponsor added nothing/);
  assert.match(await page.textContent('.gifts'), /rescuer’s own gift/);
  assert.equal(await total(), before);
  await page.click('[data-do=reset]');
  await page.click('[data-do=script]');
  assert.equal(await page.locator('.gifts td', { hasText: 'Waiting for a person to check' }).count(), 6);
  await page.click('[data-do=review]');
  assert.equal(await page.locator('.gifts td', { hasText: 'Waiting for a person to check' }).count(), 0);
  await page.click('[data-do=reset]');
  await page.click('[data-do=friend]');
  assert.match(await page.textContent('#note'), /only against receipts|an account that was checked|limits were already reached/);
  await page.click('[data-do=reset]');
  await page.click('[data-do=refund]');
  assert.match(await page.textContent('#note'), /no sandbox gift to refund/);
  await done();
});

test('when an animal goes home its chair empties and giving stops', async () => {
  const { page, done } = await visit('#ledger');
  await page.click('[data-do=home]');
  assert.ok((await page.textContent('#note')).startsWith(`${name(seats[0])} went home`));
  await page.goto(`${base}#give-${seats[0]}`);
  await page.waitForSelector('.slip');
  const slip = await page.textContent('.slip');
  assert.ok(slip.includes(`${name(seats[0])} went home`) && slip.includes(`stay with ${owner(seats[0]).name}`));
  assert.equal(await page.locator('#gift').count(), 0);
  assert.match(await page.textContent(`.seat[data-id=${seats[0]}]`), /Home!/);
  await page.click(`.seat[data-id=${seats[1]}]`);
  assert.equal(await page.locator('#gift').count(), 1);
  await done();
});

test('a mistyped ticket is caught', async () => {
  const { page, done } = await visit('#ledger');
  const found = new RegExp(`${rm(known.amount)} for ${name(known.animal)}`), wrong = known.ref.slice(0, -1) + (known.ref.endsWith('V') ? 'U' : 'V');
  for (const [typed, reply] of [[known.ref, found], [`${known.ref.toLowerCase()} `, found], [wrong, /not a ticket number/], ['<b>x</b>', /not a ticket number/]]) {
    await page.fill('#ticket', typed);
    await page.click('#find button');
    assert.match(await page.textContent('#found'), reply, typed);
  }
  await done();
});

test('a fourth colour replaces the first one ticked, and one colour always stays', async () => {
  const { page, done } = await visit('#check');
  const ticked = () => page.$$eval('[name=colors]:checked', (all) => all.map((b) => b.value));
  await page.waitForSelector('.place strong');
  for (const c of ['brown', 'cream']) await page.check(`#colors-${c}`);
  assert.deepEqual(await ticked(), ['brown', 'cream', 'white']);
  for (const c of ['brown', 'cream']) await page.uncheck(`#colors-${c}`);
  await page.click('#colors-white');
  assert.deepEqual(await ticked(), ['white']);
  await done();
});

/** Types one of Python's test listings into the form and reads the page's answer. */
async function enter(page, pet) {
  await page.check(`#species-${pet.species}`);
  await page.selectOption('#breed', pet.breed);
  await page.selectOption('#unit', '1');
  for (const key of ['age', 'quantity', 'fee', 'photos', 'videos', 'name', 'description']) await page.fill(`#${key}`, String(pet[key]));
  for (const key of ['size', 'fur', 'vaccinated', 'dewormed', 'sterilized', 'health', 'state']) await page.selectOption(`#${key}`, String(pet[key]));
  await page.check(`#gender-${pet.gender}`);
  await page.check(`#second_breed-${pet.second_breed}`);
  // A fourth colour replaces the oldest, so clear the previous animal's colours before ticking.
  const clear = async () => {
    const ticked = await page.$$eval('[name=colors]:checked', (all) => all.map((b) => b.value));
    for (const c of ticked) if (!pet.colors.includes(c)) await page.click(`#colors-${c}`);
  };
  await clear();
  for (const color of pet.colors) await page.check(`#colors-${color}`);
  await clear();
  await page.waitForTimeout(200);
}

test('new listings typed into the form get Python’s answer, from ONNX Runtime Web', async () => {
  const { page, done } = await visit('#check');
  await page.waitForFunction(() => /by ONNX Runtime Web in/.test(document.getElementById('engine')?.textContent || ''), null, { timeout: 30_000 });
  const typable = cases.filter(({ listing: p }) => (p.species === 'cat' || ['mixed', 'named'].includes(p.breed)) && p.age <= 300 && p.fee <= 3000 && p.photos <= 30 && p.quantity > 0
    && p.colors.length > 0 && new Set(p.colors).size === p.colors.length && !p.description.includes('\r'));
  assert.ok(typable.length >= 12, `${typable.length} cases can be typed`);
  for (const known of typable.slice(0, 14)) {
    await enter(page, known.listing);
    const n = Math.round(known.chance[1] * 100), written = Math.round(known.chance[0] * 100);
    assert.equal(await page.textContent('#answer h2'), `About ${n} in 100`, known.listing.name);
    const advert = (await page.textContent('#answer')).replace(/\s+/g, ' ');
    if (written !== n) assert.ok(advert.includes(`With this advert the estimate is ${written} in 100`), `${JSON.stringify(known.listing)}\n${advert}`);
  }
  await done();
});

test('stripping an advert never moves the place in line', async () => {
  const { page, done } = await visit('#check');
  await page.waitForSelector('.place strong');
  for (const example of await page.locator('[data-example]').all()) {
    await example.click();
    const place = await page.textContent('.place strong'), estimate = await page.textContent('#answer h2');
    await page.click('#bare');
    assert.equal(await page.inputValue('#photos'), '0');
    assert.equal(await page.textContent('.place strong'), place);
    assert.equal(await page.textContent('#answer h2'), estimate);
    await page.click('#bare');
  }
  await done();
});

test('the result stays in sight wherever the form is scrolled', async () => {
  // On a wide screen the result sits beside the top of the form, on a phone below its end.
  for (const [viewport, far] of [[{ width: 1280, height: 700 }, '#bare'], [{ width: 390, height: 800 }, '#age']]) {
    const { page, done } = await visit('#check', { viewport, reducedMotion: 'reduce' });
    await page.waitForSelector('.place strong');
    const place = await page.textContent('.place strong');
    await page.locator('.place strong').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => getComputedStyle(document.getElementById('peek')).visibility === 'hidden');
    await page.locator(far).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => getComputedStyle(document.getElementById('peek')).visibility === 'visible');
    assert.equal(await page.textContent('#peek b'), place);
    await done();
  }
});

test('without the ONNX runtime the page still answers, and says so', async () => {
  const { page, done } = await visit('#check', { expectErrors: true, setup: (p) => p.route('**/*.wasm', (r) => r.abort()) });
  await page.waitForFunction(() => /did not load/.test(document.getElementById('engine')?.textContent || ''));
  await enter(page, cases[4].listing);
  assert.equal(await page.textContent('#answer h2'), `About ${Math.round(cases[4].chance[1] * 100)} in 100`);
  await done();
});

test('a wrong ONNX file is noticed and not used', async () => {
  const altered = JSON.stringify(cases.map((c, i) => (i ? c : { ...c, chance: [0.5, 0.5] })));
  const { page, done } = await visit('#check', { setup: (p) => p.route('**/parity.json', (r) => r.fulfill({ contentType: 'application/json', body: altered })) });
  await page.waitForFunction(() => /did not load/.test(document.getElementById('engine')?.textContent || ''), null, { timeout: 30_000 });
  await done();
});

test('on mobile data the large runtime is not downloaded', async () => {
  const { page, requests, done } = await visit('#check', { setup: (p) => p.addInitScript(() => { Object.defineProperty(navigator, 'connection', { value: { saveData: true } }); }) });
  await page.waitForFunction(() => /mobile data/.test(document.getElementById('engine')?.textContent || ''));
  assert.deepEqual(requests.filter((u) => u.includes('vendor/')), []);
  await done();
});

test('the self-test passes in this browser', async () => {
  const { page, done } = await visit('#method');
  await page.click('#test');
  await page.waitForFunction(() => /Largest difference/.test(document.getElementById('tested').textContent), null, { timeout: 30_000 });
  assert.match(await page.textContent('#tested'), /Small reader: 36 of 36 match. ONNX Runtime Web: 36 of 36 match/);
  await done();
});

test('typed names are shown as text, never run', async () => {
  const { page, done } = await visit('#check');
  await page.waitForSelector('.place strong');
  await page.fill('#name', '<img src=x onerror="window.hacked=1">"\'');
  await page.waitForFunction(() => document.querySelector('.place').textContent.includes('<img src=x'));
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  await done();
});

test('blocked storage, and a corrupted visit, do not break the site', async () => {
  for (const script of [() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); },
    () => { localStorage.setItem('tunggu-1', '{"gifts":[{"animal":"zz"},{"animal":"a04","amount":"x"}],"clock":5,"reviewed":7,"draft":null}'); }]) {
    const { page, done } = await visit('', { setup: (p) => p.addInitScript(script) });
    await give(page, { seat: open });
    assert.equal(await page.locator('.ticket .ref').count(), 1);
    await page.click('.ticket a.button');
    await page.waitForSelector('#found strong');
    await done();
  }
});

test('when data does not arrive the page says what happened', async () => {
  const { page, done } = await visit('', { expectErrors: true, setup: (p) => p.route('**/queue.json', (r) => r.abort()) });
  assert.match(await page.textContent('main'), /The line did not load.*No gift was made/s);
  await done();
});

test('live mode sends the donor to the gateway with the ticket as reference', async () => {
  const live = { ...round, payment_links: { 1000: 'https://pay.example/ten', 2500: 'https://pay.example/twentyfive?locale=en', 5000: 'https://pay.example/fifty' } };
  const ledger = { gifts: [], other: [], payouts: [], pool: 200_000, pool_left: 200_000, given: 0, fees: 0, matched: 0 };
  let sent = null;
  const { page, done } = await visit('', { setup: async (p) => {
    await p.route('**/round.json', (r) => r.fulfill({ json: live }));
    await p.route('**/ledger.json', (r) => r.fulfill({ json: ledger }));
    await p.route('https://pay.example/**', (r) => { sent = r.request().url(); return r.fulfill({ contentType: 'text/html', body: '<h1>Gateway</h1>' }); });
  } });
  assert.equal(await page.locator('.sandbox').isVisible(), false);
  assert.equal(await page.locator('#other').count(), 0);
  await page.waitForTimeout(1300);
  await page.click('#go');
  await page.waitForURL('https://pay.example/**');
  assert.match(sent, new RegExp(`^https://pay\\.example/twentyfive\\?locale=en&client_reference_id=${seats[0].toUpperCase()}-[2-9A-Z]{8}$`));
  await done();
});

test('the embedded card works on another page and links to the right animal', async () => {
  const { page, done } = await visit('embed-demo.html');
  const card = page.locator('tunggu-card').nth(1);
  await card.locator('a').waitFor();
  assert.match(await card.locator('.text').textContent(), /Popiah.*3 dogs/s);
  assert.equal(await card.locator('a').getAttribute('href'), `${base}#give-a11`);
  await page.goto(`${base}#give-a11`);
  await page.waitForSelector('.slip');
  assert.match(await page.textContent('.slip h2'), /Popiah (seat|number) \d+/);
  await done();
});

test('nothing scrolls sideways from 320 to 1440 pixels, and every tap target is big enough', async () => {
  for (const width of [320, 360, 390, 768, 1024, 1440]) for (const hash of ['#give', '#check', '#ledger', '#method']) {
    const { page, done } = await visit(hash, { viewport: { width, height: 800 } });
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 0, `${hash} at ${width}px is ${over}px too wide`);
    const small = await page.$$eval('main button, main select, main input:not([type=radio],[type=checkbox],[tabindex="-1"])', (all) => all
      .map((e) => [e.id || e.textContent.trim().slice(0, 30), e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.5).map(([name, r]) => `${name}: ${r.height}`));
    assert.deepEqual(small, [], `${hash} at ${width}px`);
    await done();
  }
});

test('no accessibility violations in light or dark', async () => {
  for (const colorScheme of ['light', 'dark']) for (const hash of ['#give', '#check', '#ledger', '#method']) {
    const { page, done } = await visit(hash, { colorScheme, reducedMotion: 'reduce' });
    await page.waitForTimeout(300);
    await page.evaluate(axe);
    const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }));
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`), [], `${hash} ${colorScheme}`);
    await done();
  }
});

test('the whole gift can be made from the keyboard', async () => {
  const { page, done } = await visit();
  await page.focus('.seat');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('.slip h2'), `${name(seats[2])} seat 3`);
  await page.focus('[name=amount]:checked');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('#go'), 'Give RM 50');
  await page.waitForTimeout(1300);
  await page.focus('#go');
  await page.keyboard.press('Enter');
  await page.waitForSelector('dialog');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ticket');
  assert.ok(await page.evaluate(() => document.activeElement.classList.contains('ticket')), 'focus moves to the ticket');
  await done();
});

test('the copy for hosts that refuse .onnx files gives the same answers', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tunggu-'));
  execFileSync(process.execPath, [fileURLToPath(new URL('../../tools/preview.mjs', import.meta.url)), folder]);
  const copy = await serve(0, folder), page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${copy.address().port}/#method`);
  await page.click('#test');
  await page.waitForFunction(() => /Largest difference/.test(document.getElementById('tested').textContent), null, { timeout: 30_000 });
  assert.match(await page.textContent('#tested'), /ONNX Runtime Web: 36 of 36 match/);
  await page.close();
  copy.close();
});

test('the site works from a sub-folder, as on GitHub Pages', async () => {
  const root = await serve(0, fileURLToPath(new URL('../..', import.meta.url))), page = await browser.newPage(), missing = [];
  page.on('response', (r) => { if (r.status() >= 400) missing.push(r.url()); });
  for (const hash of ['#give', '#check', '#ledger', '#method']) {
    await page.goto(`http://127.0.0.1:${root.address().port}/web/${hash}`);
    await page.waitForSelector('main h1');
  }
  await page.waitForLoadState('networkidle');
  assert.deepEqual(missing, []);
  await page.close();
  root.close();
});
