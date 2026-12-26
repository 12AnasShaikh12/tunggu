// Measures what visitors download and how long the model takes, then writes docs/BUILD_REPORT.md.
//   node tools/measure.mjs [python]      python: an interpreter with the packages in requirements.txt
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform } from 'node:os';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), web = `${root}web/`;
const kb = (bytes) => `${(bytes / 1000).toLocaleString('en', { maximumFractionDigits: bytes < 100_000 ? 1 : 0 })} KB`;
const sizes = async (path) => { const body = await readFile(web + path); return { raw: body.length, gzip: gzipSync(body, { level: 9 }).length, brotli: brotliCompressSync(body).length }; };

const server = await serve(0), base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch();

/** Files a first visit asks for, until `ready` holds. */
async function load(hash, ready, throttle = 1) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage(), files = new Set();
  page.on('request', (r) => files.add(decodeURIComponent(new URL(r.url()).pathname.slice(1)) || 'index.html'));
  await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const start = Date.now();
  await page.goto(base + hash);
  await page.waitForFunction(ready, null, { timeout: 60_000 });
  const took = Date.now() - start;
  await page.waitForLoadState('networkidle');
  const list = await Promise.all([...files].map(sizes)), sum = (key) => list.reduce((n, s) => n + s[key], 0);
  await context.close();
  return { took, count: files.size, raw: sum('raw'), gzip: sum('gzip') };
}

/** Average milliseconds to score one listing, both chances and all reasons, with each reader. */
async function scoring(throttle) {
  const page = await browser.newPage();
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.goto(`${base}icon.svg`);
  await page.goto(`${base}embed-demo.html`);
  const result = await page.evaluate(async () => {
    const m = await import('/js/model.js'), cases = await m.loadParityCases(), small = await m.loadScorer(), big = await m.loadOnnx(small.card), out = {};
    for (const [name, scorer] of [['small', small], ['onnx', big]]) {
      const check = await scorer.check(cases), from = performance.now();
      for (let i = 0; i < 500; i += 1) await scorer.score(cases[i % cases.length].listing);
      out[name] = { ms: (performance.now() - from) / 500, check };
    }
    return out;
  });
  await page.close();
  return result;
}

const visits = {
  'Donor opens the Give page': await load('', () => document.querySelectorAll('.seat').length === 8),
  'Rescuer opens Check a listing, runtime skipped': await (async () => {
    const all = await load('#check', () => /ONNX Runtime Web in/.test(document.getElementById('engine')?.textContent || ''));
    const runtime = (await Promise.all(['vendor/ort/ort.wasm.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.mjs', 'vendor/ort/ort-wasm-simd-threaded.wasm', 'model/long_stay.onnx', 'model/parity.json'].map(sizes)));
    visitsWithRuntime = all;
    return { ...all, count: all.count - runtime.length, raw: all.raw - runtime.reduce((n, s) => n + s.raw, 0), gzip: all.gzip - runtime.reduce((n, s) => n + s.gzip, 0), took: null };
  })(),
};
var visitsWithRuntime;                                                 // eslint-disable-line no-var
visits['Rescuer opens Check a listing, runtime loaded'] = visitsWithRuntime;
const slow = await load('', () => document.querySelectorAll('.seat').length === 8, 4);
const fast = await scoring(1), phone = await scoring(4);
const files = Object.fromEntries(await Promise.all(['model/long_stay.onnx', 'model/long_stay.trees.json', 'vendor/ort/ort-wasm-simd-threaded.wasm'].map(async (f) => [f, await sizes(f)])));
await browser.close();
server.close();

const count = (run) => { const out = `${run.stdout}${run.stderr}`, node = /# pass (\d+)[\s\S]*# fail (\d+)/.exec(out), py = /(\d+) passed/.exec(out); return node ? `${node[1]} passed, ${node[2]} failed` : py ? `${py[1]} passed, ${/(\d+) failed/.exec(out)?.[1] || 0} failed` : 'did not run'; };
const go = (command, args) => count(spawnSync(command, args, { cwd: root, encoding: 'utf8', shell: args.some((a) => a.includes('*')) }));
const tests = [
  ['Training code: split, frozen advert, calibration, export', 'python -m pytest', go(process.argv[2] || 'python3', ['-m', 'pytest', '-q'])],
  ['Money rules, queue, Python and JavaScript parity, nightly tool', 'npm test', go(process.execPath, ['--test', 'tests/*.test.mjs'])],
  ['The site in Chromium: gifts, cheats, scoring, failures, phones, accessibility', 'npm run test:browser', go(process.execPath, ['--test', 'tests/browser/*.test.mjs'])],
];
const card = JSON.parse(await readFile(`${web}model/model_card.json`, 'utf8'));
const row = (cells) => `| ${cells.join(' | ')} |`;

await writeFile(`${root}docs/BUILD_REPORT.md`, `# Build report

Measured by \`tools/measure.mjs\`, not estimated. Machine: ${cpus()[0].model.trim()}, ${cpus().length} cores, ${platform()} ${arch()}, headless Chromium, files served locally. Real phones and networks will differ.

**The model in this build was trained on ${card.trained_on === 'adoption_prediction' ? 'the real Adoption Prediction listings' : 'made-up listings. Sizes, speed and agreement between Python and the browser are real results. Accuracy is not reported, because it would mean nothing'}.** Model \`${card.model_id}\`: ${card.size.trees} trees, ${card.size.leaves.toLocaleString('en')} leaves.

## What a visitor downloads

${row(['First visit', 'Files', 'Size', 'Size with gzip'])}
|---|---:|---:|---:|
${Object.entries(visits).map(([name, v]) => row([name, v.count, kb(v.raw), kb(v.gzip)])).join('\n')}

The donor's page loads no model and no runtime. The queue is worked out in advance and shipped as a small file.

${row(['File', 'Size', 'gzip', 'brotli'])}
|---|---:|---:|---:|
${Object.entries(files).map(([name, s]) => row([`\`${name}\``, kb(s.raw), kb(s.gzip), kb(s.brotli)])).join('\n')}

ONNX Runtime Web is ${Math.round(files['vendor/ort/ort-wasm-simd-threaded.wasm'].raw / files['model/long_stay.onnx'].raw)} times the size of the model it runs. That is why it loads only on the rescuer's page, only off mobile data, and only after the small reader has already answered.

## Speed

${row(['Measure', 'This machine', 'Slowed 4 times, a rough stand-in for a cheap phone'])}
|---|---:|---:|
${row(['Give page ready', `${visits['Donor opens the Give page'].took} ms`, `${slow.took} ms`])}
${row(['Score one listing with reasons, small reader', `${fast.small.ms.toFixed(2)} ms`, `${phone.small.ms.toFixed(2)} ms`])}
${row(['Score one listing with reasons, ONNX Runtime Web', `${fast.onnx.ms.toFixed(2)} ms`, `${phone.onnx.ms.toFixed(2)} ms`])}

## Agreement with Python

${row(['Reader', 'Test listings matched', 'Largest difference in chance'])}
|---|---:|---:|
${row(['ONNX file against LightGBM, in Python', `${card.rows.toLocaleString('en')} rows`, `${card.size.largest_margin_gap.toExponential(1)} (margin)`])}
${row(['Small reader, in Chromium', `${fast.small.check.matched} of ${fast.small.check.cases}`, fast.small.check.largest.toExponential(1)])}
${row(['ONNX Runtime Web, in Chromium', `${fast.onnx.check.matched} of ${fast.onnx.check.cases}`, fast.onnx.check.largest.toExponential(1)])}

## Tests

${row(['What', 'Command', 'Result'])}
|---|---|---|
${tests.map(([what, command, result]) => row([what, `\`${command}\``, result])).join('\n')}
`);
console.log(await readFile(`${root}docs/BUILD_REPORT.md`, 'utf8'));
