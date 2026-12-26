// The browser copy of pipeline/features.py, in the same order. tests/parity.test.mjs compares them.

const COLORS = ['black', 'brown', 'golden', 'yellow', 'cream', 'gray', 'white'];
const BREEDS = ['mixed', 'short_hair', 'medium_hair', 'long_hair', 'named'];
const STATES = ['selangor', 'kuala lumpur', 'pulau pinang', 'johor', 'perak'];
const ANSWER = { no: 0, unsure: 1, yes: 2 };
const WORD = /[^ \t\n\r\f\v\u00a0\u3000]+/g;

const clamp = (value, low, high) => Math.min(Math.max(Math.trunc(Number(value) || 0), low), high);

// Counted by code point, so an emoji or a Chinese character is one, as it is in Python.
function textCounts(text) {
  const points = Array.from(text);
  const count = (test) => points.reduce((n, c) => n + (test(c) ? 1 : 0), 0);
  return [
    Math.min((text.match(WORD) || []).length, 1000),
    Math.min(points.length, 8000),
    Math.min(count((c) => c === '!' || c === '！'), 50),
    Math.min(count((c) => c >= '0' && c <= '9'), 200),
    count((c) => c.codePointAt(0) > 127) / Math.max(points.length, 1),
  ];
}

/** One listing, as the form holds it, to the numbers the model reads. */
export function oneListing(pet) {
  const colors = new Set(pet.colors);
  const name = pet.name.trim().toLowerCase();
  const row = [
    pet.species === 'cat', clamp(pet.age, 0, 255), pet.gender === 'female', pet.gender === 'mixed',
    ...BREEDS.map((b) => pet.breed === b), pet.second_breed, Number(pet.size), Number(pet.fur),
    colors.size, ...COLORS.map((c) => colors.has(c)),
    ANSWER[pet.vaccinated], ANSWER[pet.dewormed], ANSWER[pet.sterilized],
    Number(pet.health), clamp(pet.quantity, 1, 20), ...STATES.map((s) => pet.state === s),
    clamp(pet.fee, 0, 1000), clamp(pet.photos, 0, 30), clamp(pet.videos, 0, 8),
    ...textCounts(pet.description), name !== '' && !name.startsWith('no name'),
  ];
  return Float32Array.from(row, Number);
}
