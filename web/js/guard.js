// Slows down scripts and double taps before they reach the payment page.
//
// This runs in the visitor's browser, so a determined attacker can skip it. It is not what
// protects the sponsor: ledger.js does, because only settled payments are ever matched.
// In production the same limits belong in the gateway's settings as well.

export const LIMITS = { min: 500, max: 500_000, windowMinutes: 10, attempts: 5, failures: 3, quickestMs: 1200 };

/** Returns { action: 'go' | 'fix' | 'confirm' | 'wait', reason } */
export function checkAttempt({ amount, openedAt, now, trap = '' }, recent, limits = LIMITS) {
  if (!Number.isInteger(amount) || amount < limits.min) return { action: 'fix', reason: 'too_small' };
  if (amount > limits.max) return { action: 'fix', reason: 'too_large' };
  const inWindow = recent.filter((a) => now - a.at < limits.windowMinutes * 60_000);
  if (trap) return { action: 'wait', reason: 'automated' };
  if (inWindow.filter((a) => a.failed).length >= limits.failures) return { action: 'wait', reason: 'failures' };
  if (inWindow.length >= limits.attempts) return { action: 'wait', reason: 'attempts' };
  if (now - openedAt < limits.quickestMs) return { action: 'confirm', reason: 'very_fast' };
  return { action: 'go', reason: null };
}
