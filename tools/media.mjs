// Makes the cover and screenshots for the Kaggle Media Gallery:  node tools/media.mjs
// Run it again after the real model is in place.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const folder = fileURLToPath(new URL('../media/', import.meta.url));
await mkdir(folder, { recursive: true });
const server = await serve(0), base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch();
const open = async (hash, width, height, scale = 1.5) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: 'reduce' });
  await page.goto(base + hash);
  await page.waitForSelector('main h1, main .place, tunggu-card');
  await page.waitForTimeout(400);
  return page;
};
const save = async (page, name) => { await page.screenshot({ path: `${folder}${name}.png` }); await page.close(); console.log(`media/${name}.png`); };

// The cover: the wall, the name and the row of chairs, 2 to 1.
const cover = await open('', 1120, 560);
await cover.evaluate(async () => {
  const { seat } = await import('/js/seat.js'), animals = await (await fetch('/data/animals.json')).json();
  const pick = ['a01', 'a07', 'a11', 'a24', 'a14', 'a09'].map((id) => animals.find((a) => a.id === id));
  document.body.innerHTML = `<main style="height:560px;background:var(--wall);display:grid;grid-template-rows:auto 1fr;overflow:hidden">
    <div style="padding:34px 52px 0"><h1 style="font-size:104px;letter-spacing:-.03em">Tunggu</h1><p style="font:600 31px/1.25 var(--display);margin-top:8px;max-width:none">The longest wait goes first. A sponsor doubles your gift.</p></div>
    <div style="align-self:end;display:grid;grid-template-columns:repeat(6,1fr);padding:0">${pick.map((p, i) => `<div class="seat" ${i === 3 ? 'aria-pressed="true"' : ''}>${seat(p.listing, i + 1)}</div>`).join('')}</div>
    </main><div style="position:fixed;inset:auto 0 0;height:14px;background:var(--floor)"></div>`;
  await document.fonts.ready;
});
await save(cover, 'cover');

await save(await open('', 1280, 800), '1-give');
const gift = await open('', 1280, 800);
await gift.click('.seat:nth-child(4)');
await gift.waitForTimeout(1300);
await gift.click('#go');
await gift.click('dialog .button');
await gift.waitForSelector('.ticket');
await gift.evaluate(() => scrollTo(0, 330));
await save(gift, '2-ticket');
const check = await open('#check', 1280, 800);
await check.waitForFunction(() => /ONNX Runtime Web in/.test(document.getElementById('engine')?.textContent || ''));
await check.evaluate(() => scrollTo(0, 280));
await save(check, '3-check-a-listing');
const ledger = await open('#ledger', 1280, 800);
await ledger.click('[data-do=script]');
await ledger.click('[data-do=self]');
await ledger.evaluate(() => scrollTo(0, 300));
await save(ledger, '4-ledger');
await save(await open('', 390, 844, 2), '5-phone');
await browser.close();
server.close();
