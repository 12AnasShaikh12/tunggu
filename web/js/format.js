// Words and numbers as people read them.

/** 2500 -> "RM 25", 2325 -> "RM 23.25" */
export const rm = (sen) => {
  const whole = Math.abs(sen) % 100 === 0;
  return `${sen < 0 ? '-' : ''}RM ${(Math.abs(sen) / 100).toLocaleString('en-MY', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
};

export const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-MY')} ${n === 1 ? one : many}`;

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** For the start of a sentence: 8 -> "Eight" */
export const count = (n) => WORDS[n] || String(n);

export const age = (months) => {
  if (months < 1) return 'newborn';
  if (months < 24) return plural(months, 'month');
  return plural(Math.floor(months / 12), 'year');
};

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', weekday: 'short', day: 'numeric', month: 'short' });
const FULL = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const day = (when) => DAY.format(new Date(when));
export const fullDay = (when) => FULL.format(new Date(when));

export const inHundred = (p) => Math.round(p * 100);

const BREED = { mixed: 'mixed breed', short_hair: 'domestic short hair', medium_hair: 'domestic medium hair', long_hair: 'domestic long hair', named: 'named breed' };
const SIZE = { 1: 'small', 2: 'medium', 3: 'large', 4: 'extra large' };
const COAT = { 1: 'short coat', 2: 'medium coat', 3: 'long coat' };
const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** "Male dog, 7 years, mixed breed" */
export function facts(pet) {
  const who = pet.quantity > 1 ? `${pet.quantity} ${pet.species === 'cat' ? 'cats' : 'dogs'}` : `${pet.gender === 'mixed' ? '' : `${pet.gender} `}${pet.species}`;
  return `${who[0].toUpperCase()}${who.slice(1)}, ${age(pet.age)}, ${BREED[pet.breed]}`;
}

/** What one part of the listing says, so a reason reads as a fact and not as a feature name. */
export function reasonText(reason, pet) {
  const need = ['vaccinated', 'dewormed', 'sterilized'].filter((k) => pet[k] !== 'yes');
  return {
    age: age(pet.age), breed: BREED[pet.breed], sex: pet.gender === 'mixed' ? 'mixed group' : pet.gender,
    size: SIZE[pet.size] || 'size not given', fur: COAT[pet.fur] || 'coat not given',
    color: `${list(pet.colors) || 'no'} coat`,
    vet_care: need.length ? `not confirmed ${list(need)}` : 'vaccinated, dewormed and sterilized',
    health: { 1: 'healthy', 2: 'minor injury', 3: 'serious injury' }[pet.health] || 'health not given',
    group: pet.quantity > 1 ? `${pet.quantity} in one listing` : 'single animal',
    place: pet.state ? pet.state.replace(/\b\w/g, (c) => c.toUpperCase()) : 'state not given',
  }[reason];
}
