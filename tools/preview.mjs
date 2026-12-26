// Copies the site for hosts that refuse .onnx files:  node tools/preview.mjs [folder]
// The model goes along as text, and the model card says so. Nothing else changes.
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../web/', import.meta.url)), out = process.argv[2] || 'out/preview';
await rm(out, { recursive: true, force: true });
await cp(web, out, { recursive: true });
await writeFile(`${out}/model/long_stay.onnx.txt`, (await readFile(`${out}/model/long_stay.onnx`)).toString('base64'));
await rm(`${out}/model/long_stay.onnx`);
const card = JSON.parse(await readFile(`${out}/model/model_card.json`, 'utf8'));
await writeFile(`${out}/model/model_card.json`, JSON.stringify({ ...card, onnx_file: 'long_stay.onnx.txt' }, null, 1));
console.log(`The copy is in ${out}`);
