// Films the route in docs/VIDEO_SCRIPT.md, with captions and no voice:  node tools/record_demo.mjs [out.mp4]
// Needs ffmpeg. Run it again after the real model is in place, and the video follows.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const out = process.argv[2] || 'out/demo.mp4', FPS = 30, WIDTH = 1280, HEIGHT = 720, BAR = 92;
await mkdir(dirname(out), { recursive: true });
const server = await serve(0), base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1.5, reducedMotion: 'no-preference' });

// The site runs in a frame, with a caption bar below it and a drawn pointer above it.
await page.route('**/film.html', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><style>
  @font-face{font-family:A;src:url(/fonts/atkinson-hyperlegible-next.woff2)}body{margin:0;background:#1b1440;overflow:hidden}
  iframe{display:block;border:0;width:${WIDTH}px;height:${HEIGHT - BAR}px;background:#fff}
  p{margin:0;height:${BAR}px;display:flex;align-items:center;padding:0 40px;color:#fff;font:500 25px/1.25 A,sans-serif}
  svg{position:fixed;left:0;top:0;width:30px;filter:drop-shadow(0 2px 3px #0006);pointer-events:none}</style>
  <iframe name="site" src="/"></iframe><p id="caption"></p>
  <svg id="pointer" viewBox="0 0 24 24"><path d="M4 2l15 12-7 1 4 7-3 1.500-4-7-5 5z" fill="#fff" stroke="#1b1440" stroke-width="1.600" stroke-linejoin="round"/></svg>` }));
await page.goto(`${base}film.html`);
const site = page.frame('site');
await site.waitForSelector('.seat');
await site.evaluate(() => document.fonts.ready);

const temporary = out.replace(/\.mp4$/, '.part.mp4');
const film = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
  '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-movflags', '+faststart', temporary], { stdio: ['pipe', 'inherit', 'inherit'] });
let frames = 0, last = null, at = { x: 640, y: 420 };
const write = async (picture, times = 1) => { for (let i = 0; i < times; i += 1) { frames += 1; if (!film.stdin.write(picture)) await once(film.stdin, 'drain'); } };
const shoot = async () => { last = await page.screenshot({ type: 'jpeg', quality: 92 }); await write(last); };
const hold = async (seconds) => { await shoot(); await write(last, Math.round(seconds * FPS) - 1); };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const say = (text) => page.evaluate((t) => { document.getElementById('caption').textContent = t; }, text);
const point = (x, y) => page.evaluate(([a, b]) => { document.getElementById('pointer').style.transform = `translate(${a - 5}px,${b - 3}px)`; }, [x, y]);

async function moveTo(target) {
  const box = await target.boundingBox(), to = { x: box.x + Math.min(box.width / 2, 260), y: box.y + box.height / 2 }, from = at;
  const steps = Math.max(8, Math.min(20, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 40)));
  for (let i = 1; i <= steps; i += 1) {
    const t = ease(i / steps);
    at = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    await point(at.x, at.y);
    await shoot();
  }
}
/** Bring something into view by moving the page a little in each frame. */
async function scrollTo(selector, offset = 24) {
  const [from, to] = await site.evaluate(([s, o]) => {
    document.documentElement.style.scrollBehavior = 'auto';
    const y = s ? document.querySelector(s).getBoundingClientRect().top + scrollY - o : 0;
    return [scrollY, Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight))];
  }, [selector, offset]);
  const steps = Math.max(1, Math.min(24, Math.round(Math.abs(to - from) / 28)));
  for (let i = 1; i <= steps; i += 1) { await site.evaluate((y) => window.scrollTo(0, y), from + (to - from) * ease(i / steps)); await shoot(); }
}
const click = async (target, wait = 250) => { await moveTo(target); await page.mouse.click(at.x, at.y); await page.waitForTimeout(wait); await hold(0.5); };
/** Play the page's own animations one frame at a time. */
async function play(seconds) {
  for (let i = 0; i <= seconds * FPS; i += 1) { await site.evaluate((ms) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ms; }), (i * 1000) / FPS); await shoot(); }
  await site.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
}
const go = async (label, ready) => { await scrollTo(null); await click(site.locator('nav a', { hasText: label })); await site.waitForSelector(ready); await page.waitForTimeout(250); };

await point(at.x, at.y);
await say('Some shelter animals wait far longer than others. Each week eight get a seat, and a sponsor doubles what you give them.');
await hold(6);
await say('Pick an animal and an amount. The sponsor’s share and the payment fee show before you pay.');
await click(site.locator('.seat').nth(3));
await scrollTo('.floor', 6);
await click(site.locator('.amounts label').nth(2));
await hold(4.5);
await click(site.locator('#go'));
if (!(await site.locator('dialog').count())) await click(site.locator('#go'));
await say('This payment page is simulated, and no money moves.');
await hold(3.5);
await moveTo(site.locator('dialog .button').first());
await page.mouse.click(at.x, at.y);
await say('The ticket number is also the payment reference, so the gift can be followed from payment to payout.');
await play(0.95);
await hold(5.5);

await say('A rescuer can check a new animal. The drawing and the estimate use the same details, on this device.');
await go('Check a listing', '.place strong');
await site.waitForFunction(() => /by ONNX Runtime Web in/.test(document.getElementById('engine')?.textContent || ''), null, { timeout: 30_000 });
await scrollTo('.check', 0);
await click(site.locator('[data-example]').nth(2), 400);
await hold(1.6);
await click(site.locator('[data-example]').nth(0), 400);
await click(site.locator('.chips label', { hasText: 'Brown' }), 300);
await scrollTo('#sterilized', 330);
await moveTo(site.locator('#health'));
await site.selectOption('#health', '2');
await page.waitForTimeout(400);
await hold(3.4);
await say('Now strip the advert: no photos, no text, no name. The place in line does not move, so a bad advert cannot earn match money.');
await scrollTo('#photos', 260);
await click(site.locator('#bare'), 450);
await hold(6.5);

await say('Tested only on rescuers the model has never seen: GroupKFold on RescuerID.');
await go('Method', '#test');
await hold(3.5);
await scrollTo('.bench', 10);
await hold(3);
await scrollTo('#test', 330);
await say('One button proves that this browser gives the same answers as Python.');
await moveTo(site.locator('#test'));
await page.mouse.click(at.x, at.y);
await site.waitForFunction(() => /Largest difference/.test(document.getElementById('tested').textContent), null, { timeout: 60_000 });
await hold(5);

await say('Every gift is public, by ticket number. After seven days’ hold it clears for payout.');
await go('Ledger', '[data-do=week]');
await hold(2);
await scrollTo('.bench', 10);
await click(site.locator('[data-do=week]'));
await scrollTo('.pool', 100);
await hold(3.2);
await say('Try to cheat: a script sends six gifts. They wait until a person has checked them.');
await scrollTo('.bench', 10);
await click(site.locator('[data-do=script]'));
await scrollTo('#note', 60);
await hold(5.5);
await say('A rescuer pays for their own animal. The sponsor adds nothing.');
await scrollTo('.bench', 10);
await click(site.locator('[data-do=self]'));
await scrollTo('#note', 60);
await hold(5);
await say('When someone goes home, the chair is empty.');
await scrollTo('.bench', 10);
await click(site.locator('[data-do=home]'));
await go('Give', '.seat');
await hold(4.5);

await say('Hosting costs cents per 1,000 users. The payment fee is the real cost, so donors see it.');
await go('Method', '#gift');
await scrollTo('.cost', 90);
for (const [id, values] of [['#donors', [3, 4, 5, 6]], ['#gift', [30, 40, 50]]]) {
  for (const v of values) { await site.locator(id).fill(String(v)); const box = await site.locator(id).boundingBox(), share = await site.locator(id).evaluate((e) => (e.value - e.min) / (e.max - e.min)); at = { x: box.x + 10 + (box.width - 20) * share, y: box.y + box.height / 2 }; await point(at.x, at.y); await hold(0.2); }
}
await hold(4);
await say('Any website can add this card with one line of code.');
await site.goto(`${base}embed-demo.html`);
await site.locator('tunggu-card a').first().waitFor();
await hold(5);
await site.goto(base);
await site.waitForSelector('.seat');
await say('Simulated for now: payments and the sponsor. Working today: the model, the money rules and the ledger. Open source.');
await hold(6.5);

film.stdin.end();
const [code] = await once(film, 'close');
await browser.close();
server.close();
if (code !== 0) throw new Error(`ffmpeg stopped with code ${code}`);
await rename(temporary, out);
const seconds = frames / FPS;
console.log(`${out}: ${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}, ${((await stat(out)).size / 1e6).toFixed(1)} MB`);
if (seconds > 180) throw new Error('The video is over 3 minutes.');
