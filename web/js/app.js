// Opens the right page for the address. Four pages, one document, no framework.
import { store } from './store.js';

const PAGES = { give: () => import('./give.js'), check: () => import('./check.js'), ledger: () => import('./ledger-page.js'), method: () => import('./method.js') };
const main = document.getElementById('main');
let first = true;

async function open() {
  const [page, ...rest] = location.hash.slice(1).split('-'), name = page in PAGES ? page : 'give';
  if (location.hash === '#main') return;
  document.querySelectorAll('nav a').forEach((a) => (a.hash === `#${name}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  try {
    const view = await PAGES[name]();
    if (!rest.length) scrollTo({ top: 0, behavior: 'instant' });
    await view.show(main, rest.join('-') || null);
    if (!first) main.focus({ preventScroll: true });
    first = false;
  } catch (error) {
    console.error(error);
    main.innerHTML = '<div class="wrap notice"><h1>This page did not load</h1><p style="margin:14px 0 20px">The connection may have dropped. No gift was made.</p><button class="button" id="retry">Try again</button></div>';
    document.getElementById('retry').addEventListener('click', () => location.reload());
  }
}

try {
  await store.open();
  document.querySelector('.sandbox').hidden = store.live;
  addEventListener('hashchange', open);
  await open();
} catch (error) {
  console.error(error);
  main.innerHTML = '<div class="wrap notice"><h1>The line did not load</h1><p style="margin:14px 0 20px">The connection may have dropped. No gift was made.</p><button class="button" id="retry">Try again</button></div>';
  document.getElementById('retry').addEventListener('click', () => location.reload());
}
