// The rescuer's page: describe an animal, see where it would stand, and why. Scored on this device.
import { store } from './store.js';
import { loadScorer, loadOnnx, onMeteredData } from './model.js';
import { seat } from './seat.js';
import { age, escape, inHundred, reasonText } from './format.js';

const BLANK = { species: 'dog', name: '', age: 24, breed: 'mixed', second_breed: false, gender: 'female', colors: ['brown'], size: 2, fur: 1,
  vaccinated: 'yes', dewormed: 'yes', sterilized: 'no', health: 1, quantity: 1, state: 'selangor', fee: 0, photos: 3, videos: 0, description: '' };
const EXAMPLES = {
  'Old dog, bare advert': { name: 'Teh', age: 120, colors: ['black', 'white'], size: 3, sterilized: 'yes', photos: 1, description: 'Old dog, needs home.' },
  'Kitten, full advert': { species: 'cat', name: 'Kuih', age: 3, breed: 'short_hair', colors: ['golden', 'white'], size: 1, photos: 8, videos: 1, vaccinated: 'no',
    description: 'Kuih was found in a flower pot in Subang. He eats well, uses the litter box and falls asleep on shoulders. First vaccine is booked for next week.' },
  'Three hurt puppies': { name: 'Bola, Bulan and Bintang', age: 2, colors: ['cream', 'brown'], quantity: 3, health: 2, gender: 'mixed', vaccinated: 'no', dewormed: 'no', photos: 2, description: 'Three puppies, one with a sore leg.' },
};
const COLOR = { black: '#35313d', brown: '#80502f', golden: '#d18a2f', yellow: '#eec565', cream: '#f3e2c2', gray: '#8f96a6', white: '#fcfaf6' };
const REASON = { age: 'Age', breed: 'Breed', sex: 'Sex', size: 'Size', fur: 'Coat length', color: 'Colour', vet_care: 'Vet care', health: 'Health', group: 'How many', place: 'Place' };

let pet = null, small = null, big = null, waiting = null, timer = 0, runtime = 'off', bare = null, turn = 0, watch = null;
const $ = (id) => document.getElementById(id);

const chips = (name, options, { many = false } = {}) => `<div class="chips">${options.map(([value, label, swatch]) => `
  <label><input type="${many ? 'checkbox' : 'radio'}" name="${name}" id="${name}-${value}" value="${value}"><span>${swatch ? `<i style="background:${swatch}"></i>` : ''}${label}</span></label>`).join('')}</div>`;
const field = (label, inner, full) => `<div class="field ${full ? 'full' : ''}" role="group" aria-label="${label}"><span>${label}</span>${inner}</div>`;
const input = (id, label, inner, full) => `<div class="field ${full ? 'full' : ''}"><label for="${id}">${label}</label>${inner}</div>`;
const number = (id, max) => `<input id="${id}" name="${id}" type="number" inputmode="numeric" min="0" max="${max}" step="1">`;
const select = (id, options) => `<select id="${id}" name="${id}">${options.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
const YES = [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']];
const BREEDS = { dog: [['mixed', 'Mixed breed'], ['named', 'A named breed']],
  cat: [['short_hair', 'Domestic short hair'], ['medium_hair', 'Domestic medium hair'], ['long_hair', 'Domestic long hair'], ['mixed', 'Mixed breed'], ['named', 'A named breed']] };

export function show(main) {
  pet ||= store.draft ? { ...BLANK, ...store.draft } : { ...BLANK, name: 'Teh', ...EXAMPLES['Old dog, bare advert'] };
  main.innerHTML = `
    <section class="head"><div class="wrap"><h1>Check a listing</h1><p>Describe the animal and see where it would stand in this week’s line. The estimate is made on this device, and nothing you type is sent.</p></div></section>
    ${store.places.trained_on === 'adoption_prediction' ? '' : '<p class="alert"><span class="wrap">This copy of the model learned from made-up listings, so its answers show how the page works and say nothing about real animals.</span></p>'}
    <div class="wrap check">
      <form id="listing" novalidate>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map((k) => `<button class="button plain small" type="button" data-example="${k}">${k}</button>`).join('')}</div>
        <fieldset><legend>The animal</legend><p class="soft">These facts decide the place in line.</p><div class="grid">
          ${field('Dog or cat', chips('species', [['dog', 'Dog'], ['cat', 'Cat']]))}
          ${input('age', 'Age', `<div class="pair">${number('age', 300)}<select id="unit" aria-label="Unit for age"><option value="1">months</option><option value="12">years</option></select></div>`)}
          ${input('breed', 'Breed', '<select id="breed" name="breed"></select>')}
          ${field('Mixed with another breed', chips('second_breed', [['true', 'Yes'], ['false', 'No']]))}
          ${field('Sex', chips('gender', [['female', 'Female'], ['male', 'Male'], ['mixed', 'Mixed group']]), true)}
          ${field('Colours, up to three', chips('colors', Object.entries(COLOR).map(([k, c]) => [k, k[0].toUpperCase() + k.slice(1), c]), { many: true }), true)}
          ${input('size', 'Size when grown', select('size', [[1, 'Small'], [2, 'Medium'], [3, 'Large'], [4, 'Extra large']]))}
          ${input('fur', 'Coat', select('fur', [[1, 'Short'], [2, 'Medium'], [3, 'Long']]))}
          ${input('vaccinated', 'Vaccinated', select('vaccinated', YES))}${input('dewormed', 'Dewormed', select('dewormed', YES))}
          ${input('sterilized', 'Spayed or neutered', select('sterilized', YES))}
          ${input('health', 'Health', select('health', [[1, 'Healthy'], [2, 'Minor injury'], [3, 'Serious injury']]))}
          ${input('quantity', 'Animals in this listing', number('quantity', 20))}
          ${input('state', 'State', select('state', [['selangor', 'Selangor'], ['kuala lumpur', 'Kuala Lumpur'], ['pulau pinang', 'Pulau Pinang'], ['johor', 'Johor'], ['perak', 'Perak'], ['', 'Another state']]))}
        </div></fieldset>
        <fieldset><legend>The advert</legend><p class="soft">These help adopters. They never change the place in line, so a thin advert cannot buy a match.</p><div class="grid">
          ${input('name', 'Name', '<input id="name" name="name" autocomplete="off" maxlength="60">')}
          ${input('fee', 'Adoption fee, RM', number('fee', 3000))}
          ${input('photos', 'Photos', number('photos', 30))}${input('videos', 'Videos', number('videos', 8))}
          ${input('description', 'Description', '<textarea id="description" name="description" maxlength="8000"></textarea>', true)}
        </div><button class="button plain small" type="button" id="bare" style="margin-top:18px"></button></fieldset>
      </form>
      <section class="answer" id="answer" aria-label="Estimate"><p>Loading the model.</p></section>
    </div><button class="peek" id="peek" type="button" aria-hidden="true" tabindex="-1"></button>`;
  $('peek').addEventListener('click', () => $('answer').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  // The bar repeats the result whenever the drawing with the place in line is out of sight.
  watch?.disconnect();
  watch = new IntersectionObserver((seen) => $('peek')?.classList.toggle('away', seen.at(-1).isIntersecting));
  fill();
  const form = $('listing');
  form.addEventListener('input', () => { bare = null; read(); later(); });
  form.addEventListener('submit', (e) => e.preventDefault());
  form.querySelectorAll('[data-example]').forEach((b) => b.addEventListener('click', () => { pet = { ...BLANK, ...EXAMPLES[b.dataset.example] }; bare = null; fill(); answer(); }));
  $('bare').addEventListener('click', () => {
    const before = bare;
    bare = before ? null : { name: pet.name, photos: pet.photos, videos: pet.videos, description: pet.description };
    pet = { ...pet, ...(before || { name: '', photos: 0, videos: 0, description: '' }) };
    fill();
    answer();
  });
  start();
}

async function start() {
  try { small ||= await loadScorer(); } catch { $('answer').innerHTML = '<p class="warn">The model did not load. Check the connection and reload the page.</p>'; return; }
  await answer();
  if (big || waiting) return;
  if (onMeteredData()) { runtime = 'skipped'; await answer(); return; }
  runtime = 'loading';
  waiting = loadOnnx(small.card).then((scorer) => { big = scorer; runtime = 'on'; }, (error) => { runtime = 'failed'; console.info('ONNX Runtime Web was not used:', error.message); })
    .finally(() => { waiting = null; answer(); });
  await answer();
}

function fill() {
  $('breed').innerHTML = BREEDS[pet.species].map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  if (!BREEDS[pet.species].some(([v]) => v === pet.breed)) pet.breed = BREEDS[pet.species][0][0];
  const years = pet.age >= 24 && pet.age % 12 === 0;
  $('unit').value = years ? '12' : '1';
  for (const [key, value] of Object.entries(pet)) {
    const one = $(key);
    if (one && 'value' in one) one.value = key === 'age' && years ? value / 12 : value;
    else document.querySelectorAll(`[name="${key}"]`).forEach((b) => { b.checked = Array.isArray(value) ? value.includes(b.value) : String(value) === b.value; });
  }
  $('bare').textContent = bare ? 'Put the advert back' : 'Strip the advert and see';
  store.draft = pet;
  store.save();
}

function read() {
  const form = $('listing'), data = new FormData(form), whole = (key, low, high) => Math.min(Math.max(Math.trunc(Number(data.get(key)) || 0), low), high);
  const species = data.get('species'), changed = species !== pet.species;
  const ticked = data.getAll('colors'), added = ticked.find((c) => !pet.colors.includes(c));
  let colors = pet.colors.filter((c) => ticked.includes(c));
  if (added) colors = [...colors, added].slice(-3);
  if (!colors.length) colors = pet.colors.slice(0, 1);
  const breed = changed ? BREEDS[species][0][0] : data.get('breed');
  pet = { species, breed, colors, name: data.get('name'), description: data.get('description'), gender: data.get('gender'), state: data.get('state'),
    age: Math.min(Math.round((Number(data.get('age')) || 0) * Number($('unit').value)), 300), second_breed: data.get('second_breed') === 'true',
    size: Number(data.get('size')), fur: Number(data.get('fur')), health: Number(data.get('health')), quantity: whole('quantity', 1, 20),
    vaccinated: data.get('vaccinated'), dewormed: data.get('dewormed'), sterilized: data.get('sterilized'),
    fee: whole('fee', 0, 3000), photos: whole('photos', 0, 30), videos: whole('videos', 0, 8) };
  if (changed) fill();
  document.querySelectorAll('[name=colors]').forEach((b) => { b.checked = colors.includes(b.value); });
  $('bare').textContent = 'Strip the advert and see';
  store.draft = pet;
  store.save();
}

const later = () => { clearTimeout(timer); timer = setTimeout(answer, 90); };

async function answer() {
  const scorer = big || small;
  if (!scorer || !$('answer')) return;
  const mine = turn += 1, from = performance.now(), result = await scorer.score(pet), took = performance.now() - from, place = await store.placeFor(result.queue, small);
  if (mine !== turn || !$('answer')) return;       // a newer answer is already on its way
  const n = inHundred(result.queue), written = inHundred(result.asWritten), gap = written - n;
  const name = escape(pet.name.trim() || 'This animal'), top = result.reasons.slice(0, 5), most = Math.max(...top.map((r) => Math.abs(r.change)), 0.1);
  const box = $('answer');
  watch?.disconnect();
  $('peek').innerHTML = `<b>${place.place} of ${place.of}</b><span>${place.slot ? 'matched seat' : 'waiting in line'}, about ${n} in 100</span>`;
  box.innerHTML = `
    <div class="stage"><div class="seat" style="${place.slot ? '--shell:var(--mark);--lip:var(--mark-deep);--digit:#1b1440' : ''}">${seat(pet, place.place)}</div>
      <p class="place" role="status"><strong>${place.place} of ${place.of}</strong>${place.slot ? `${name} would get a matched seat this week.` : `${name} would wait in line. The first ${store.round.slots} have a matched seat.`}</p></div>
    <div><h2>About ${n} in 100</h2>
      <p>Out of 100 animals like this, the model expects about ${n} to end up in the slowest adoption group.</p>
      <div class="crowd" role="img" aria-label="${n} of 100 squares filled">${Array.from({ length: 100 }, (_, i) => `<i${i < n ? ' class="on"' : ''}></i>`).join('')}</div></div>
    <div><h3>What moves it</h3>
      ${top.length ? `<ul class="reasons">${top.map((r) => `<li><span>${REASON[r.reason]}: ${escape(reasonText(r.reason, pet))}</span><span class="bar" aria-hidden="true"><i class="${r.change < 0 ? 'less' : ''}" style="--w:${Math.round(100 * Math.abs(r.change) / most)}"></i></span><b>${r.change > 0 ? '+' : '−'}${Math.max(1, inHundred(Math.abs(r.change)))}</b></li>`).join('')}</ul>` : `<p>Nothing stands out. This is close to the most common ${pet.species} in the data.</p>`}
      <p class="soft">Each line compares this animal with the most common ${pet.species}. It shows what the model leans on, not a cause.</p></div>
    <div><h3>The advert</h3>
      <p>${gap > 0 ? `With this advert the estimate is ${written} in 100, which is ${gap} worse than with a typical one. More photos or a fuller description may help adopters.`
        : gap < 0 ? `With this advert the estimate is ${written} in 100, ${-gap} better than with a typical one.` : `This advert does about as well as a typical one.`} The place in line uses ${n} either way.</p></div>
    <p class="soft" id="engine">${{ on: `Scored here by ONNX Runtime Web in ${took.toFixed(1)} ms.`, loading: `Scored here in ${took.toFixed(1)} ms by the small reader while ONNX Runtime Web loads.`, skipped: 'Scored here by the small reader, to save your mobile data.', failed: 'Scored here by the small reader, because ONNX Runtime Web did not load. The answer is the same.', off: 'Scored here.' }[runtime]}</p>`;
  watch?.observe(box.querySelector('.stage .place'));
}
