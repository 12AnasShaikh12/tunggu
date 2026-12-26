// Who holds a matched slot this week: highest queue score first, at most `cap` per rescuer.
// pipeline/evaluate.py measures this same rule on held-out rescuers.

export function rank(animals) {
  return [...animals].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}

export function pickSlots(animals, { slots, cap }) {
  const used = new Map(), chosen = new Set();
  for (const pet of rank(animals)) {
    if (chosen.size === slots) break;
    const n = used.get(pet.rescuer) || 0;
    if (n >= cap) continue;
    used.set(pet.rescuer, n + 1);
    chosen.add(pet.id);
  }
  return chosen;
}

/** Slot holders first, then everyone else, each in score order. The place is the ticket number. */
export function buildQueue(animals, rule) {
  const holders = pickSlots(animals, rule), order = rank(animals);
  return [...order.filter((a) => holders.has(a.id)), ...order.filter((a) => !holders.has(a.id))]
    .map((a, i) => ({ id: a.id, place: i + 1, slot: holders.has(a.id), score: a.score }));
}
