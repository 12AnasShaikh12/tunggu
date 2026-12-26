// The nightly job. Reads the payment gateway's settlement export and works out who is owed what.
//
//   node tools/reconcile.mjs tools/sample-settlements.csv --now 2027-01-05T03:00:00+08:00 --out out
//
// Writes   ledger.json   public: tickets, amounts and states. No payer ids.
//          payouts.csv   for whoever makes the bank transfers. Nothing is sent automatically.
// Options  --paid paid.json      { "r1": 12345 }  sen already transferred to each rescuer
//          --reviewed list.json  [ "A04-..." ]    tickets a person has checked and cleared
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readTicket, settle } from '../web/js/ledger.js';

/** "25.00" to 2500 without floating point. Returns null when the text is not an amount. */
export function toSen(text) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : null;
}

/** A small CSV reader: quoted fields, doubled quotes, either line ending, a leading byte-order mark. */
export function parseCsv(text) {
  const body = `${text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd()}\n`, rows = [[]];
  let field = '', quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (quoted && c === '"' && body[i + 1] === '"') { field += '"'; i += 1; }
    else if (c === '"') quoted = !quoted;
    else if (!quoted && (c === ',' || c === '\n')) {
      rows.at(-1).push(field);
      field = '';
      if (c === '\n') rows.push([]);
    } else field += c;
  }
  const [header, ...lines] = rows.filter((r) => r.some((value) => value.trim() !== ''));
  return (lines || []).map((r) => Object.fromEntries(header.map((name, i) => [name.trim().toLowerCase(), (r[i] || '').trim()])));
}

/** Gateway rows to ledger rows. Anything unreadable is reported, never guessed. */
export function readExport(text, knownAnimals) {
  const rows = [], problems = [];
  parseCsv(text).forEach((line, i) => {
    const ticket = readTicket(line.reference || ''), amount = toSen(line.amount || ''), fee = toSen(line.fee || '0');
    const status = (line.status || '').toLowerCase(), late = (when) => Number.isNaN(Date.parse(when));
    const wrong = !ticket.ok ? 'the ticket is not one of ours' : !knownAnimals.has(ticket.animal) ? 'no such animal'
      : amount === null || amount === 0 || fee === null ? 'the amount cannot be read'
        : !['settled', 'refunded', 'failed', 'pending'].includes(status) ? `unknown status "${line.status}"`
          : late(line.paid_at) || (status === 'settled' && late(line.settled_at)) ? 'a date is missing' : null;
    if (wrong) problems.push({ line: i + 2, reference: line.reference || '', problem: wrong });
    else rows.push({ ref: ticket.ref, animal: ticket.animal, payer: line.payer_id, amount, fee, status, paid_at: line.paid_at, settled_at: line.settled_at || null });
  });
  return { rows, problems };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    now: { type: 'string' }, paid: { type: 'string' }, reviewed: { type: 'string' }, out: { type: 'string', default: 'out' } } });
  if (!positionals[0]) throw new Error('Name the settlement file: node tools/reconcile.mjs export.csv');
  const load = async (path) => JSON.parse(await readFile(path, 'utf8'));
  const web = (name) => new URL(`../web/data/${name}`, import.meta.url);
  const [round, animals, rescuers, queue] = await Promise.all(['round.json', 'animals.json', 'rescuers.json', 'queue.json'].map((n) => load(web(n))));
  // Seats are fixed for the whole round. A queue from another week would match the wrong animals.
  if (queue.round !== round.id) throw new Error(`queue.json is for "${queue.round}" but round.json is "${round.id}". Run: npm run queue`);
  const { rows, problems } = readExport(await readFile(positionals[0], 'utf8'), new Set(animals.map((a) => a.id)));
  const now = values.now || new Date().toISOString();
  const result = settle(round, new Set(queue.queue.filter((q) => q.slot).map((q) => q.id)), animals, rescuers, rows, {
    now, paid: values.paid ? await load(values.paid) : {}, reviewed: values.reviewed ? await load(values.reviewed) : [] });

  await mkdir(values.out, { recursive: true });
  await writeFile(`${values.out}/ledger.json`, `${JSON.stringify({ round: round.id, as_of: now, ...result }, null, 1)}\n`);
  const sen = (v) => (v / 100).toFixed(2), name = Object.fromEntries(rescuers.map((r) => [r.id, r.name]));
  const lines = result.payouts.map((p) => [p.rescuer, `"${name[p.rescuer]}"`, sen(p.due), sen(p.recover), sen(p.needs_receipts), sen(p.waiting)].join(','));
  await writeFile(`${values.out}/payouts.csv`, `rescuer,name,pay_now,recover,needs_receipts,waiting\n${lines.join('\n')}\n`);
  console.log(`${rows.length} payments read, ${problems.length} problems. Given RM ${sen(result.given)}, matched RM ${sen(result.matched)}, `
    + `fees RM ${sen(result.fees)}, pool left RM ${sen(result.pool_left)}.`);
  for (const p of problems) console.log(`  line ${p.line} (${p.reference || 'no reference'}): ${p.problem}`);
  if (problems.length) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
