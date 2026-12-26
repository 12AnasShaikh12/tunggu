// One chair in the row, with whoever is sitting on it. An empty chair means someone went home.
import { animals } from './pet.js';

export function seat(pet, number) {
  return `<svg viewBox="0 -34 200 328" aria-hidden="true">
    <path d="M34 216C26 158 28 118 40 99c9-14 111-14 120 0 12 19 14 59 6 117z" fill="var(--shell)"/><rect x="82" y="100" width="36" height="9" rx="4.500" fill="var(--lip)"/>
    <path d="M-2 252h204v9H-2zM95 246h10v44H95zM70 284h60v10H70z" fill="var(--floor-deep)"/>
    ${pet ? `<g class="pet">${animals(pet)}</g>` : '<g transform="rotate(-4 100 160)"><path d="M60 138h80v44H60z" fill="#fff"/><text x="100" y="168" text-anchor="middle" font-family="Gabarito, sans-serif" font-weight="800" font-size="23" fill="#1b1440">Home!</text></g>'}
    <rect x="16" y="211" width="168" height="37" rx="13" fill="var(--lip)"/><path d="M29 213.500h142" stroke="var(--shell)" stroke-width="4" stroke-linecap="round"/>
    <text x="100" y="240" text-anchor="middle" font-family="Gabarito, sans-serif" font-weight="800" font-size="25" fill="var(--digit)">${number}</text></svg>`;
}
