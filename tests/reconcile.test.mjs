import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, readExport, toSen } from '../tools/reconcile.mjs';
import { settle } from '../web/js/ledger.js';
import { payUrl } from '../web/js/give.js';

const root = fileURLToPath(new URL('..', import.meta.url)), data = (name) => JSON.parse(readFileSync(join(root, 'web/data', `${name}.json`), 'utf8'));
const NOW = '2027-01-04T10:00:00+08:00';

test('amounts are read exactly or not at all', () => {
  for (const [text, sen] of [['25', 2500], ['25.5', 2550], ['25.05', 2505], ['0.29', 29], ['1000000.01', 100000001]]) assert.equal(toSen(text), sen);
  for (const text of ['', '-5', '1,000', '25.005', '1e3', 'RM 5', '.5']) assert.equal(toSen(text), null, text);
});

test('CSV quirks from spreadsheets are handled', () => {
  assert.deepEqual(parseCsv('\uFEFFReference,Note\r\nA1,"a, ""b""\nc"\r\n\r\n'), [{ reference: 'A1', note: 'a, "b"\nc' }]);
  assert.deepEqual(parseCsv(''), []);
});

test('rows that cannot be trusted are listed, not guessed', () => {
  const head = 'reference,payer_id,amount,fee,status,paid_at,settled_at\n', good = 'A04-57D4NACU,p,50.00,2.50,settled,2026-12-26,2026-12-27';
  const { rows, problems } = readExport(`${head}${good}\nA04-57D4NACV,p,50.00,2.50,settled,2026-12-26,2026-12-27\nA04-57D4NACU,p,fifty,0,settled,2026-12-26,2026-12-27\n`
    + 'A04-57D4NACU,p,50.00,0,maybe,2026-12-26,2026-12-27\nA04-57D4NACU,p,50.00,0,settled,2026-12-26,\n', new Set(['a04']));
  assert.equal(rows.length, 1);
  assert.deepEqual(problems.map((p) => [p.line, p.problem]), [[3, 'the ticket is not one of ours'], [4, 'the amount cannot be read'], [5, 'unknown status "maybe"'], [6, 'a date is missing']]);
});

test('the nightly tool and the website reach the same ledger', () => {
  const out = mkdtempSync(join(tmpdir(), 'tunggu-'));
  execFileSync(process.execPath, ['tools/reconcile.mjs', 'tools/sample-settlements.csv', '--now', NOW, '--out', out], { cwd: root });
  const { round, as_of: asOf, ...tool } = JSON.parse(readFileSync(join(out, 'ledger.json'), 'utf8'));
  const slots = new Set(data('queue').queue.filter((q) => q.slot).map((q) => q.id));
  const site = settle(data('round'), slots, data('animals'), data('rescuers'), data('payments'), { now: NOW });
  assert.deepEqual(tool, JSON.parse(JSON.stringify(site)));
  assert.equal(readFileSync(join(out, 'ledger.json'), 'utf8').includes('p01'), false, 'payer ids stay out of the public file');
  assert.equal(readFileSync(join(out, 'payouts.csv'), 'utf8').trim().split('\n').length, data('rescuers').length + 1);
});

test('a file with problems still gives a ledger, and the exit code raises the alarm', () => {
  const out = mkdtempSync(join(tmpdir(), 'tunggu-')), file = join(out, 'bad.csv');
  writeFileSync(file, `${readFileSync(join(root, 'tools/sample-settlements.csv'), 'utf8')}XX,p,1.00,0,settled,2026-12-26,2026-12-27\n`);
  const run = spawnSync(process.execPath, ['tools/reconcile.mjs', file, '--now', NOW, '--out', out], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stdout, /15 payments read, 1 problems/);
  assert.match(run.stdout, /line 17 \(XX\)/);
});

test('payment links carry the ticket and keep their own settings', () => {
  const round = { payment_links: { 2500: 'https://pay.example/x?locale=ms' } };
  assert.equal(payUrl(round, 'A04-57D4NACU', 2500), 'https://pay.example/x?locale=ms&client_reference_id=A04-57D4NACU');
  assert.equal(payUrl(round, 'A04-57D4NACU', 1000), null);
  assert.equal(payUrl({}, 'A04-57D4NACU', 2500), null);
});

test('the published queue fits the model, holds no scores and respects the limit per rescuer', () => {
  execFileSync(process.execPath, ['tools/score-animals.mjs', '--check'], { cwd: root });
  const { queue } = data('queue'), owner = Object.fromEntries(data('animals').map((a) => [a.id, a.rescuer])), used = {};
  assert.ok(queue.every((q) => !('score' in q)));
  for (const q of queue.filter((x) => x.slot)) used[owner[q.id]] = (used[owner[q.id]] || 0) + 1;
  assert.ok(Object.values(used).every((n) => n <= data('round').rescuer_cap));
  assert.equal(queue.filter((q) => q.slot).length, data('round').slots);
});
