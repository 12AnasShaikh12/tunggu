# Build report

Measured by `tools/measure.mjs`, not estimated. Machine: Intel(R) Xeon(R) Processor @ 2.30GHz, 2 cores, linux x64, headless Chromium, files served locally. Real phones and networks will differ.

**The model in this build was trained on the real Adoption Prediction listings.** Model `fbe2bc9f1f4f`: 279 trees, 4,185 leaves.

## What a visitor downloads

| First visit | Files | Size | Size with gzip |
|---|---:|---:|---:|
| Donor opens the Give page | 20 | 157 KB | 102 KB |
| Rescuer opens Check a listing, runtime skipped | 22 | 344 KB | 159 KB |
| Rescuer opens Check a listing, runtime loaded | 27 | 15,619 KB | 4,060 KB |

The donor's page loads no model and no runtime. The queue is worked out in advance and shipped as a small file.

| File | Size | gzip | brotli |
|---|---:|---:|---:|
| `model/long_stay.onnx` | 303 KB | 41.5 KB | 34.8 KB |
| `model/long_stay.trees.json` | 170 KB | 54.8 KB | 40.5 KB |
| `vendor/ort/ort-wasm-simd-threaded.wasm` | 14,849 KB | 3,827 KB | 2,449 KB |

ONNX Runtime Web is 49 times the size of the model it runs. That is why it loads only on the rescuer's page, only off mobile data, and only after the small reader has already answered.

## Speed

| Measure | This machine | Slowed 4 times, a rough stand-in for a cheap phone |
|---|---:|---:|
| Give page ready | 181 ms | 339 ms |
| Score one listing with reasons, small reader | 0.17 ms | 0.72 ms |
| Score one listing with reasons, ONNX Runtime Web | 0.25 ms | 0.63 ms |

## Agreement with Python

| Reader | Test listings matched | Largest difference in chance |
|---|---:|---:|
| ONNX file against LightGBM, in Python | 14,993 rows | 2.6e-6 (margin) |
| Small reader, in Chromium | 36 of 36 | 8.5e-9 |
| ONNX Runtime Web, in Chromium | 36 of 36 | 2.3e-7 |

## Tests

| What | Command | Result |
|---|---|---|
| Training code: split, frozen advert, calibration, export | `python -m pytest` | 16 passed, 0 failed |
| Money rules, queue, Python and JavaScript parity, nightly tool | `npm test` | 25 passed, 0 failed |
| The site in Chromium: gifts, cheats, scoring, failures, phones, accessibility | `npm run test:browser` | 28 passed, 0 failed |
