// Scores a listing on the visitor's own device. Nothing about the listing is sent anywhere.
//
// Two readers for one set of trees:
//   * the JSON copy, a few lines of JavaScript, ready at once and on any phone;
//   * ONNX Runtime Web, the standard way to run the exported model, which is a far larger
//     download. It takes over once it has loaded and has matched Python on the test cases.
// Either gives the same answer, so a failed or skipped download changes nothing for the visitor.

import { oneListing } from './features.js';

const here = (path) => new URL(path, import.meta.url);

/** Walk every tree and add up the leaves. `x <= threshold` in float32, as in the ONNX file. */
export function readTrees(json) {
  const feature = Int16Array.from(json.feature), threshold = Float32Array.from(json.threshold);
  const left = Int32Array.from(json.left), right = Int32Array.from(json.right), value = Float32Array.from(json.value);
  return async (rows) => rows.map((x) => {
    let sum = 0;
    for (const root of json.roots) {
      let at = root;
      while (feature[at] >= 0) at = x[feature[at]] <= threshold[at] ? left[at] : right[at];
      sum += value[at];
    }
    return sum;
  });
}

/** The calibrator turns a tree total into "this many in 100". Same arithmetic as calibrate.py. */
export function calibrate(map, margin) {
  let p;
  if (map.kind === 'platt') p = 1 / (1 + Math.exp(-(map.slope * margin + map.intercept)));
  else {
    const { x, y } = map, last = x.length - 1;
    if (margin <= x[0]) p = y[0];
    else if (margin >= x[last]) p = y[last];
    else {
      let i = 1;
      while (x[i] < margin) i += 1;
      p = y[i - 1] + (y[i] - y[i - 1]) * (margin - x[i - 1]) / (x[i] - x[i - 1]);
    }
  }
  return Math.min(Math.max(p, 0.01), 0.99);
}

export class Scorer {
  constructor(card, margins, engine = 'json') {
    Object.assign(this, { card, margins, engine });
    this.traits = card.traits;
    this.advert = Object.values(card.typical_advert);
    this.at = Object.fromEntries(card.features.map((name, i) => [name, i]));
  }

  /** The same animal with a typical advert. Match places are ranked on this row only. */
  freeze(row) {
    const held = Float32Array.from(row);
    held.set(this.advert, this.traits);
    return held;
  }

  /** Both chances for one listing, and what moved the queue score, in a single batch. */
  async score(listing) {
    const row = oneListing(listing), held = this.freeze(row);
    const typical = this.card.typical_traits[listing.species];
    const swaps = Object.entries(this.card.reasons).map(([reason, names]) => {
      const other = Float32Array.from(held);
      names.forEach((name, i) => { other[this.at[name]] = typical[reason][i]; });
      return { reason, other };
    });
    const margins = await this.margins([row, held, ...swaps.map((s) => s.other)]);
    const queue = calibrate(this.card.calibrators.frozen, margins[1]);
    return {
      features: row, margins: margins.slice(0, 2), queue,
      asWritten: calibrate(this.card.calibrators.actual, margins[0]),
      reasons: swaps.map(({ reason }, i) => ({
        reason, change: queue - calibrate(this.card.calibrators.frozen, margins[i + 2]),
      })).filter((r) => Math.abs(r.change) >= 0.01).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)),
    };
  }

  /** Repeat Python's answers. Returns how many cases matched and the largest difference. */
  async check(cases, tolerance = 1e-4) {
    let matched = 0, largest = 0;
    for (const known of cases) {
      const got = await this.score(known.listing);
      const gaps = [got.asWritten - known.chance[0], got.queue - known.chance[1],
        ...Array.from(got.features, (v, i) => (v - known.features[i]) / Math.max(1, Math.abs(known.features[i])))];
      const worst = Math.max(...gaps.map(Math.abs));
      largest = Math.max(largest, worst);
      if (worst <= tolerance) matched += 1;
    }
    return { cases: cases.length, matched, largest, engine: this.engine };
  }
}

const json = async (path) => {
  const answer = await fetch(here(path));
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer.json();
};

/** Ready after about 100 KB. */
export async function loadScorer() {
  const [card, trees] = await Promise.all([json('../model/model_card.json'), json('../model/long_stay.trees.json')]);
  return new Scorer(card, readTrees(trees));
}

/** Large download: skip it when the visitor pays by the megabyte or asked for less data. */
export const onMeteredData = () => {
  const link = globalThis.navigator?.connection;
  return Boolean(link && (link.saveData || link.type === 'cellular' || /2g|3g/.test(link.effectiveType || '')));
};

/** Some hosts refuse files that end in .onnx. tools/preview.mjs then ships the same bytes as text. */
async function modelBytes(card) {
  const name = card.onnx_file || 'long_stay.onnx', file = await fetch(here(`../model/${name}`));
  if (!file.ok) throw new Error(`model: ${file.status}`);
  return name.endsWith('.txt') ? Uint8Array.from(atob(await file.text()), (c) => c.charCodeAt(0)) : new Uint8Array(await file.arrayBuffer());
}

/** ONNX Runtime Web on one thread, because static hosts rarely send the headers threads need. */
export async function loadOnnx(card, onProgress = () => {}) {
  const ort = await import('../vendor/ort/ort.wasm.min.mjs');
  const answer = await fetch(here('../vendor/ort/ort-wasm-simd-threaded.wasm'));
  if (!answer.ok) throw new Error(`runtime: ${answer.status}`);
  const parts = [];
  let bytes = 0;
  for (let reader = answer.body.getReader(), step; !(step = await reader.read()).done;) {
    parts.push(step.value);
    onProgress(bytes += step.value.length);
  }
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await new Blob(parts).arrayBuffer();
  ort.env.wasm.wasmPaths = { mjs: here('../vendor/ort/ort-wasm-simd-threaded.mjs').href };
  const session = await ort.InferenceSession.create(await modelBytes(card), { executionProviders: ['wasm'] });
  const width = card.features.length;
  const scorer = new Scorer(card, async (rows) => {
    const batch = new Float32Array(rows.length * width);
    rows.forEach((row, i) => batch.set(row, i * width));
    const out = await session.run({ listing: new ort.Tensor('float32', batch, [rows.length, width]) });
    return Array.from(out.margin.data);
  }, 'onnx');
  const result = await scorer.check(await json('../model/parity.json'));
  if (result.matched !== result.cases) throw new Error(`ONNX matched ${result.matched} of ${result.cases} test cases`);
  return scorer;
}

export const loadParityCases = () => json('../model/parity.json');
