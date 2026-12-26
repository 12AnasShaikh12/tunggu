// A giving card for any website, such as a listing page.
//
//   <script type="module" src="https://YOUR-SITE/embed.js"></script>
//   <tunggu-card animal="a04"></tunggu-card>     one animal
//   <tunggu-card></tunggu-card>                  whoever is first in line
//
// It reads two small public files from the site that hosts this script and links back to it.
// No cookies, no tracking, no model download. It draws in a shadow root, so styles do not mix.
import { portrait } from './js/pet.js';
import { escape, facts } from './js/format.js';

const site = new URL('.', import.meta.url), files = new Map();
const load = (name) => {
  if (!files.has(name)) files.set(name, fetch(new URL(`data/${name}.json`, site)).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); }));
  return files.get(name);
};

const STYLE = `:host{display:block;max-width:460px;font:16px/1.45 system-ui,sans-serif;color:#1b1440}
  .card{display:grid;grid-template-columns:116px minmax(0,1fr);background:#fff;border:2px solid #ddd8ec;border-radius:14px;overflow:hidden}
  .face{background:#f7b3c3;display:grid;align-items:end}svg{display:block;width:100%;height:auto}.text{padding:14px 16px}
  h3{margin:0;font-size:1.15rem}p{margin:4px 0 0;color:#564f78}.match{color:#1b1440;font-weight:600}
  a{display:inline-block;margin-top:12px;padding:11px 18px;border-radius:10px;background:#2238bd;color:#fff;font-weight:700;text-decoration:none}
  a:hover{background:#1a2c98}a:focus-visible{outline:3px solid #1b1440;outline-offset:3px}`;

class TungguCard extends HTMLElement {
  static observedAttributes = ['animal'];
  connectedCallback() { this.draw(); }
  attributeChangedCallback() { if (this.isConnected) this.draw(); }
  async draw() {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    try {
      const [animals, { queue }] = await Promise.all([load('animals'), load('queue')]);
      const place = this.hasAttribute('animal') ? queue.find((q) => q.id === this.getAttribute('animal')) : queue[0];
      const pet = animals.find((a) => a.id === place?.id);
      if (!pet) throw new Error(`no animal "${this.getAttribute('animal')}"`);
      const name = escape(pet.listing.name), link = (to, text) => `<a href="${escape(new URL(to, site).href)}" target="_blank" rel="noopener">${text}</a>`;
      root.innerHTML = `<style>${STYLE}</style><div class="card"><div class="face">${portrait(pet.listing)}</div><div class="text"><h3>${name}${pet.home ? ' went home' : ''}</h3>
        ${pet.home ? `<p>See who is still waiting.</p>${link('#give', 'Meet them')}` : `<p>${facts(pet.listing)}</p><p>${escape(pet.need)}.</p>${place.slot ? '<p class="match">A sponsor doubles gifts this week, up to a limit.</p>' : ''}${link(`#give-${pet.id}`, `Give to ${name}`)}`}</div></div>`;
    } catch (error) {
      root.innerHTML = '';                            // The host page never shows a broken card.
      console.warn('tunggu-card:', error.message);
    }
  }
}

if (!customElements.get('tunggu-card')) customElements.define('tunggu-card', TungguCard);
