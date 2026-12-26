// Draws an animal from the same details the model reads: species, age, size, coat, colours,
// health and how many share the listing. Original drawings, no photographs.

const COAT = { black: '#35313d', brown: '#80502f', golden: '#d18a2f', yellow: '#eec565', cream: '#f3e2c2', gray: '#8f96a6', white: '#fcfaf6' };
const NIGHT = '#1d1826', PINK = '#ef9aa8';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
const light = (hex) => rgb(hex).reduce((n, v, i) => n + v * [0.3, 0.59, 0.11][i], 0) / 255;
const both = (draw) => `${draw}<g transform="matrix(-1 0 0 1 200 0)">${draw}</g>`;
const hash = (text) => Array.from(text).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

let serial = 0;

function look(pet) {
  let coats = (pet.colors.length ? pet.colors : ['brown']).map((c) => COAT[c]);
  if (coats.length > 2) coats = [...coats].sort((a, b) => light(b) - light(a));     // patches sit on the palest coat
  const [main, second = null, third = null] = coats, seed = hash(pet.name + pet.breed), dark = light(main) < 0.32;
  const old = pet.age >= 84, young = pet.age < 6;
  const shade = mix(main, dark ? '#000000' : '#5b2b3d', dark ? 0.35 : 0.16);
  const pale = second && light(second) > light(main) ? second : mix(main, '#ffffff', dark ? 0.16 : 0.45);
  return { main, second, third, seed, dark, old, young, shade, pale, muzzle: old ? mix(pale, '#f4f0ec', 0.65) : pale };
}

function eyes(l, cat) {
  const y = cat ? 77 : 71;
  const iris = cat ? ['#b9cf4a', '#efb23c', '#7fc0b4'][l.seed % 3] : l.dark ? '#c07f3c' : '#4a2c22';
  const eye = cat
    ? `<ellipse cx="81" cy="${y}" rx="8" ry="8.6" fill="${iris}"/><ellipse cx="81.5" cy="${y}" rx="3.2" ry="7" fill="${NIGHT}"/>`
    : `<circle cx="81" cy="${y}" r="6.4" fill="${iris}"/><circle cx="81" cy="${y}" r="${l.dark ? 4.2 : 5}" fill="${NIGHT}"/>`;
  // Older animals: lids that droop towards the outside, which reads as gentle rather than cross.
  const lid = l.old ? `<path d="M69 ${y - 11}h25l-2 4.500c-8 .5-15 4-21 10z" fill="${l.main}"/><path d="M71.500 ${y + 2.6}c4.500-5 11-8.300 18.500-8.600" fill="none" stroke="${mix(l.main, l.dark ? '#ffffff' : NIGHT, l.dark ? 0.3 : 0.45)}" stroke-width="2" stroke-linecap="round"/>` : '';
  const shine = [83.2, 121.2].map((x) => `<circle cx="${x}" cy="${y - (l.old ? 0 : 2.6)}" r="1.900" fill="#fff"/>`).join('');
  return both(eye + lid) + shine;
}

function dogHead(l, id) {
  const kind = l.seed % 3, ear = l.second && light(l.second) < light(l.main) ? mix(l.second, l.main, 0.1) : l.shade;
  const ears = kind === 0
    ? '<path d="M70 48C50 40 36 60 36 90c0 14 16 16 22 4 5-11 8-24 16-34z"/>'
    : kind === 1 ? '<path d="M64 62 54 24c-1-6 5-9 10-5l28 22z"/>'
      : '<path d="M62 60 60 34c0-5 5-8 9-5l24 13zM60 34c-10-2-17 6-16 18 8-1 14-5 18-10z"/>';
  const patch = l.third || (l.second && !(l.pale === l.second)) ? (l.third || l.second) : l.second;
  const inside = `${l.second ? `<path d="M96 30c26-4 46 12 46 40 0 14-10 22-22 20s-22-14-24-28z" fill="${patch}" opacity="${l.pale === patch ? 0 : 1}"/>` : ''}
    ${l.second === l.pale || l.seed % 4 === 1 ? `<path d="M93 34c2 16 0 26-6 40h26c-6-14-8-24-6-40z" fill="${l.muzzle}"/>` : ''}`;
  const brows = l.dark ? both(`<ellipse cx="82" cy="59" rx="4.500" ry="2.800" fill="${l.old ? '#cfc8cc' : mix(l.main, '#e2a35c', 0.75)}"/>`) : '';
  return `<g fill="${ear}">${both(ears)}</g>
    <clipPath id="${id}h"><rect x="60" y="36" width="80" height="72" rx="34"/></clipPath>
    <rect x="60" y="36" width="80" height="72" rx="34" fill="${l.main}"/><g clip-path="url(#${id}h)">${inside}</g>
    <ellipse cx="100" cy="92" rx="25" ry="18" fill="${l.muzzle}"/>${brows}${eyes(l, false)}
    <path d="M90 81c0-5 20-5 20 0 0 6-6 9-10 9s-10-3-10-9z" fill="${NIGHT}"/><ellipse cx="96" cy="80.500" rx="3" ry="1.400" fill="#fff" opacity=".45"/>
    <path d="M100 90v5m0 0c-3 5-10 5-12 1m12-1c3 5 10 5 12 1" fill="none" stroke="${NIGHT}" stroke-width="2.600" stroke-linecap="round"/>
    ${l.seed % 3 === 1 && !l.old ? `<path d="M95 99h10v6a5 5 0 0 1-10 0z" fill="${PINK}"/>` : ''}`;
}

function catHead(l, id, fur) {
  const stripes = l.second && l.pale !== l.second || (!l.second && !l.dark && light(l.main) < 0.8);
  const line = mix(l.main, l.second && l.pale !== l.second ? l.second : '#4a2a20', 0.6);
  const patch = l.pale === l.second ? null : l.second;
  const tufts = fur > 1 ? both(`<path d="M60 82c-6 2-9 5-10 9 4 0 6 1 7 4 3-2 7-2 10 1z" fill="${l.main}"/>`) : '';
  const ear = (fill) => `<path d="M60 74 58 30c0-6 6-8 10-4l26 22z" fill="${fill}"/><path d="M66 60 65 38l16 14z" fill="${PINK}"/>`;
  return `${ear(l.third || l.main)}<g transform="matrix(-1 0 0 1 200 0)">${ear(l.third ? l.second : l.main)}</g>${tufts}
    <clipPath id="${id}h"><path d="M57 78c0-24 18-34 43-34s43 10 43 34-20 34-43 34-43-10-43-34z"/></clipPath>
    <g clip-path="url(#${id}h)"><path d="M50 30h100v90H50z" fill="${l.main}"/>
      ${l.third ? `<path d="M103 30h50v54c-24 6-46 0-50-20z" fill="${l.second}"/><path d="M47 30h46c4 18-10 38-46 40z" fill="${l.third}"/>` : ''}
      ${!l.third && patch && l.seed % 2 ? `<path d="M104 30h50v56c-22 6-46-4-50-24z" fill="${patch}"/>` : ''}
      ${l.second === l.pale ? `<path d="M100 58c-4 18-22 22-24 38 0 20 48 20 48 0-2-16-20-20-24-38z" fill="${l.muzzle}"/>` : ''}
      ${stripes && !l.third && !(patch && l.seed % 2) ? `<g stroke="${line}" stroke-width="4.500" stroke-linecap="round"><path d="M100 44v12M88 46l3 9M112 46l-3 9M56 82l11 2M57 92l10-1M144 82l-11 2M143 92l-10-1"/></g>` : ''}</g>
    ${both(`<ellipse cx="91.500" cy="94" rx="10" ry="8" fill="${l.muzzle}"/>`)}${eyes(l, true)}
    <path d="M95 86h10c1 0 2 1 1 2l-5 5c-1 1-1 1-2 0l-5-5c-1-1 0-2 1-2z" fill="${l.dark ? '#7a5560' : '#e07f8f'}"/>
    <path d="M100 93v2m0 0c-2 4-8 4-10 1m10-1c2 4 8 4 10 1" fill="none" stroke="${l.dark ? '#b7aab4' : NIGHT}" stroke-width="2" stroke-linecap="round"/>
    ${both(`<path d="M80 93 54 90M80 97l-25 4" stroke="${l.dark ? '#d8d0d6' : mix(l.main, NIGHT, 0.55)}" stroke-width="1.400" stroke-linecap="round"/>`)}`;
}

function body(l, cat, pet, id) {
  const long = pet.fur === 3, sock = l.second === l.pale || l.third ? l.pale : l.main;
  const shape = cat ? 'M100 98c-24 0-30 28-33 60-3 34-1 56 11 56h44c12 0 14-22 11-56-3-32-9-60-33-60z'
    : 'M100 98c-28 0-37 26-40 58-4 36-3 58 12 58h56c15 0 16-22 12-58-3-32-12-58-40-58z';
  const tail = cat ? 'M128 204c30 8 40-18 30-38-5-10-2-18 5-22' : 'M136 200c20 2 32-12 30-34';
  const spots = l.second && l.pale !== l.second && !l.third
    ? `<path d="M56 140c18-6 32 8 28 26s-20 20-34 14zM150 176c-18-6-28 6-24 20s14 20 30 18z" fill="${l.second}"/>` : l.third
      ? `<path d="M56 130c22-4 30 14 24 30s-20 16-34 10z" fill="${l.second}"/><path d="M152 170c-20-8-32 6-26 22s16 24 34 22z" fill="${l.third}"/>` : '';
  const bands = cat && l.second && l.pale !== l.second && !l.third
    ? `<g stroke="${mix(l.main, l.second, 0.6)}" stroke-width="6" stroke-linecap="round" fill="none"><path d="M60 140l16 4M58 158l18 3M58 176l16 1M140 140l-16 4M142 158l-18 3M142 176l-16 1"/></g>` : spots;
  const bandage = pet.health === 2 ? '<path d="M103.500 172h17v17h-17z" fill="#fff"/><path d="M103.500 177h17M103.500 183h17" stroke="#d9d3de" stroke-width="1.500"/>' : '';
  return `<path d="${tail}" fill="none" stroke="${l.shade}" stroke-width="${long ? 20 : cat ? 11 : 13}" stroke-linecap="round"/>
    <clipPath id="${id}b"><path d="${shape}"/></clipPath><path d="${shape}" fill="${l.main}"/><g clip-path="url(#${id}b)">${bands}</g>
    ${both(`<ellipse cx="${cat ? 73 : 68}" cy="198" rx="${cat ? 17 : 20}" ry="17" fill="${l.shade}"/>`)}
    <path d="M100 106c-17 0-21 14-18 28 2 11 9 17 18 17s16-6 18-17c3-14-1-28-18-28z" fill="${l.pale}" opacity="${l.dark && !l.second ? 0.6 : 1}"/>
    ${long ? `<path d="M70 104c0 12 4 16 8 24 4-2 6-2 8 4 4 2 5 6 14 10 9-4 10-8 14-10 2-6 4-6 8-4 4-8 8-12 8-24z" fill="${l.pale}"/>` : ''}
    ${both(`<path d="M80 150h16v58H80z" fill="${l.main}"/><path d="M96 156v46" stroke="${l.shade}" stroke-width="2.500" stroke-linecap="round"/><path d="M75 212c0-10 5-14 13-14s13 4 13 14z" fill="${sock}"/>
      <path d="M84 206v6M91 206v6" stroke="${mix(sock, NIGHT, 0.35)}" stroke-width="1.800" stroke-linecap="round"/>`)}${bandage}`;
}

/** One animal, seated, facing you. The drawing sits on y = 214 in a 200-wide space. */
function one(pet) {
  const l = look(pet), id = `p${serial += 1}`, cat = pet.species === 'cat';
  const grow = l.young ? 0.74 : [0, 0.86, 0.95, 1.04, 1.1][pet.size] || 0.95, head = l.young ? 1.1 : 0.98;
  const cone = pet.health === 3 ? '<path d="M64 112 30 34c22-20 118-20 140 0l-34 78c-18 8-54 8-72 0z" fill="#fff" opacity=".62"/><path d="M30 34c22-20 118-20 140 0" fill="none" stroke="#fff" stroke-width="4"/>' : '';
  return `<g transform="translate(100 214) scale(${grow}) translate(-100 -214)">${body(l, cat, pet, id)}
    <g class="head"><g transform="translate(100 104) scale(${head}) translate(-100 -104)">${cone}${cat ? catHead(l, id, pet.fur) : dogHead(l, id)}</g></g></g>`;
}

/** Everyone on the listing, up to three. Extra animals sit behind. */
export function animals(pet) {
  const n = Math.min(Math.max(1, Number(pet.quantity) || 1), 3);
  if (n === 1) return one(pet);
  const colors = pet.colors.length ? pet.colors : ['brown'];
  const twin = (i) => one({ ...pet, name: `${pet.name}${i}`, colors: colors.map((_, k) => colors[(k + i) % colors.length]) });
  const place = (i, x, s) => `<g transform="translate(${x} ${214 * (1 - s)}) scale(${s})">${twin(i)}</g>`;
  return n === 2 ? place(1, 52, 0.84) + place(0, -20, 0.88) : place(1, -20, 0.66) + place(2, 88, 0.66) + place(0, 31, 0.7);
}

const label = (pet) => {
  const text = `${pet.name || 'Unnamed'}, ${pet.quantity > 1 ? `${pet.quantity} ` : ''}${pet.colors.join(' and ')} ${pet.species}${pet.quantity > 1 ? 's' : ''}`;
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
};

/** The face alone, for lists. */
export const portrait = (pet) => `<svg viewBox="${pet.quantity > 1 ? '0 10 200 200' : pet.age < 6 ? '48 60 104 104' : '36 14 128 128'}" role="img" aria-label="${label(pet)}">${animals(pet)}</svg>`;

/** The whole animal. */
export const figure = (pet) => `<svg viewBox="0 0 200 222" role="img" aria-label="${label(pet)}">${animals(pet)}</svg>`;
