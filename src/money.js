// Money is stored as integer paise (1 rupee = 100 paise). Floating point can't represent 0.1
// exactly (0.1 + 0.2 !== 0.3), and those errors pile up across many expenses, so floats never
// touch an amount here.

import { ValidationError } from './errors.js';

export const MAX_PAISE = 1_000_000_000; // ₹1 crore per expense is plenty
const AMOUNT_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;
const PERCENT_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;
const FULL_BASIS_POINTS = 10_000; // 100.00%

/** "1250.5" | 1250.5 -> 125050 paise. Rejects negatives, >2 decimals, NaN, exponents. */
export function toPaise(value, field = 'amount') {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !AMOUNT_PATTERN.test(text.trim())) {
    throw new ValidationError(`${field} must be a positive amount with at most 2 decimals`);
  }
  const [rupees, fraction = ''] = text.trim().split('.');
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  if (paise <= 0 || paise > MAX_PAISE) {
    throw new ValidationError(`${field} must be between ₹0.01 and ₹1,00,00,000`);
  }
  return paise;
}

/** 125050 -> "1250.50" */
export function formatPaise(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** "33.33" -> 3333 basis points */
export function toBasisPoints(value) {
  const text = String(value).trim();
  if (!PERCENT_PATTERN.test(text)) {
    throw new ValidationError('percentages must be numbers with at most 2 decimals');
  }
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/**
 * Split total across memberIds equally. ₹100 / 3 = 33.34 + 33.33 + 33.33: leftover paise go to
 * the first members (sorted by id) so the shares always add up to exactly the total.
 */
export function splitEqual(totalPaise, memberIds) {
  if (memberIds.length === 0) throw new ValidationError('split needs at least one member');
  const ids = [...memberIds].sort((a, b) => a - b);
  const base = Math.floor(totalPaise / ids.length);
  const leftover = totalPaise - base * ids.length;
  return new Map(ids.map((id, i) => [id, base + (i < leftover ? 1 : 0)]));
}

/** Exact amounts per member; must add up to the total to the paisa. */
export function splitExact(totalPaise, sharesByMember) {
  const shares = new Map(
    Object.entries(sharesByMember).map(([id, amount]) => [Number(id), toPaise(amount, 'share')]),
  );
  const sum = [...shares.values()].reduce((a, b) => a + b, 0);
  if (sum !== totalPaise) {
    throw new ValidationError(
      `exact shares add up to ₹${formatPaise(sum)}, expected ₹${formatPaise(totalPaise)}`,
    );
  }
  return shares;
}

/**
 * Percentage split using the largest-remainder method: floor every share, then hand the leftover
 * paise to the members whose shares were rounded down the most.
 */
export function splitPercent(totalPaise, percentByMember) {
  const entries = Object.entries(percentByMember).map(([id, pct]) => [Number(id), toBasisPoints(pct)]);
  const totalBp = entries.reduce((sum, [, bp]) => sum + bp, 0);
  if (totalBp !== FULL_BASIS_POINTS) {
    throw new ValidationError(`percentages add up to ${totalBp / 100}%, expected 100%`);
  }
  const raw = entries.map(([id, bp]) => {
    const exact = totalPaise * bp; // in paise * basis points, still an integer
    return { id, floor: Math.floor(exact / FULL_BASIS_POINTS), remainder: exact % FULL_BASIS_POINTS };
  });
  let leftover = totalPaise - raw.reduce((sum, r) => sum + r.floor, 0);
  const byRemainder = [...raw].sort((a, b) => b.remainder - a.remainder || a.id - b.id);
  const bonus = new Set();
  for (const r of byRemainder) {
    if (leftover === 0) break;
    bonus.add(r.id);
    leftover -= 1;
  }
  return new Map(raw.map((r) => [r.id, r.floor + (bonus.has(r.id) ? 1 : 0)]));
}
