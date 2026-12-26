// Starts a week: scores web/data/animals.json with web/model and writes web/data/queue.json.
// Donors read that small file, so their pages never download a model. It holds places and reasons,
// not scores: a public "hard to adopt" number could come true just by being read.
//
// In the sandbox it also writes sample gifts that fit the new line, as the website's payments.json
// and as tools/sample-settlements.csv for the nightly tool.
//
//   node tools/score-animals.mjs          write the files
//   node tools/score-animals.mjs --check  fail if they do not match the model and the animals
import { readFile, writeFile } from 'node:fs/promises';
import { newTicket } from '../web/js/ledger.js';
import { Scorer, readTrees } from '../web/js/model.js';
import { buildQueue } from '../web/js/queue.js';

const web = new URL('../web/', import.meta.url);
const load = async (path) => JSON.parse(await readFile(new URL(path, web), 'utf8'));
const [card, trees, animals, rescuers, round] = await Promise.all(
  ['model/model_card.json', 'model/long_stay.trees.json', 'data/animals.json', 'data/rescuers.json', 'data/round.json'].map(load));

async function makeQueue() {
  const scorer = new Scorer(card, readTrees(trees)), reasons = new Map(), scored = [];
  for (const pet of animals) {
    const result = await scorer.score(pet.listing);
    reasons.set(pet.id, result.reasons.filter((r) => r.change >= 0.02).slice(0, 3).map((r) => r.reason));
    scored.push({ id: pet.id, rescuer: pet.rescuer, score: result.queue });
  }
  const queue = buildQueue(scored, { slots: round.slots, cap: round.rescuer_cap });
  return { model_id: card.model_id, trained_on: card.trained_on, round: round.id,
    queue: queue.map(({ id, place, slot }) => ({ id, place, slot, reasons: reasons.get(id) })) };
}

/** Fifteen made-up gifts that show each rule once: a match, a limit reached, no seat, a refund, a failure. */
function sampleGifts({ queue }) {
  const kind = (id) => rescuers.find((r) => r.id === animals.find((a) => a.id === id).rescuer).kind;
  const seats = queue.filter((q) => q.slot).map((q) => q.id), rest = queue.filter((q) => !q.slot).map((q) => q.id);
  const full = seats.slice(1).findLast((id) => kind(id) === 'shelter') || seats.at(-1), open = seats.filter((id) => id !== full);
  const opened = Date.parse(round.opened), when = (day, hour, minute = 0) => new Date(opened + ((day * 24 + hour) * 60 + minute) * 60_000).toISOString();
  return [
    [0, 9, open[0], 'p01', 5000], [0, 20, open[2], 'p02', 2500], [1, 8, full, 'p03', 10000], [1, 13, open[3], 'p04', 2500], [1, 21, rest[6], 'p05', 1000],
    [2, 12, full, 'p06', 5000], [2, 22, open[4], 'p07', 2500, 'refunded'], [3, 19, full, 'p08', 5000], [4, 7, rest[3], 'p02', 2000], [4, 23, open[1], 'p09', 2500],
    [5, 10, open[5], 'p10', 1000], [6, 18, full, 'p11', 2500], [7, 11, open[2], 'p12', 5000], [8, 9, open[6], 'p01', 2500], [8, 21, open[1], 'p13', 1000, 'failed'],
  ].map(([day, hour, animal, payer, amount, status = 'settled'], i) => ({
    ref: newTicket(animal, [3, 5, 11, 2, 19, 8].map((start, k) => start + i * [7, 13, 5, 17, 3, 11][k])), animal, payer, amount,
    fee: status === 'settled' ? Math.round(amount * round.fee.percent / 100) + round.fee.fixed : 0, status,
    paid_at: when(day, hour, (i * 17) % 60), settled_at: status === 'failed' ? null : when(day + 1, 3),
  }));
}

const lines = (list) => `[\n${list.map((item) => ` ${JSON.stringify(item)}`).join(',\n')}\n]\n`, ringgit = (sen) => (sen / 100).toFixed(2);
const queue = await makeQueue(), files = [[new URL('data/queue.json', web), `${JSON.stringify(queue, null, 1)}\n`]];
if (!round.payment_links) {
  const gifts = sampleGifts(queue);
  files.push([new URL('data/payments.json', web), lines(gifts)], [new URL('sample-settlements.csv', import.meta.url),
    `reference,payer_id,amount,fee,status,paid_at,settled_at\n${gifts.map((g) => [g.ref, g.payer, ringgit(g.amount), ringgit(g.fee), g.status, g.paid_at, g.settled_at || ''].join(',')).join('\n')}\n`]);
}
if (process.argv.includes('--check')) {
  for (const [file, text] of files) {
    if (await readFile(file, 'utf8').catch(() => '') !== text) {
      console.error(`${file.pathname} is out of date. Run: npm run queue`);
      process.exit(1);
    }
  }
  console.log('The line matches the model and the animals');
} else {
  for (const [file, text] of files) await writeFile(file, text);
  const name = Object.fromEntries(animals.map((a) => [a.id, a.listing.name]));
  console.log(queue.queue.map((q) => `${String(q.place).padStart(2)}  ${q.slot ? 'matched' : '       '}  ${name[q.id].padEnd(10)} ${q.reasons.join(', ')}`).join('\n'));
}
