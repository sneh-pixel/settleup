import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { computeBalances, simplifyDebts } from '../../src/settle.js';

const expense = (paidBy, shares) => ({ paidBy, shares: new Map(Object.entries(shares).map(([k, v]) => [Number(k), v])) });

/** Applying the suggested transfers must leave everyone at exactly zero. */
function applyTransfers(balances, transfers) {
  const after = new Map(balances);
  for (const t of transfers) {
    after.set(t.from, after.get(t.from) + t.amountPaise);
    after.set(t.to, after.get(t.to) - t.amountPaise);
  }
  return after;
}

describe('computeBalances', () => {
  test('payer is owed what others consumed', () => {
    // Sneha (1) pays 300 for three people, 100 each.
    const balances = computeBalances([1, 2, 3], [expense(1, { 1: 100, 2: 100, 3: 100 })], []);
    assert.deepEqual([...balances], [[1, 200], [2, -100], [3, -100]]);
  });

  test('settlements move balances toward zero', () => {
    const balances = computeBalances(
      [1, 2],
      [expense(1, { 1: 50, 2: 50 })],
      [{ from: 2, to: 1, amountPaise: 50 }],
    );
    assert.deepEqual([...balances], [[1, 0], [2, 0]]);
  });

  test('members with no expenses still appear at zero', () => {
    assert.deepEqual([...computeBalances([7, 8], [], [])], [[7, 0], [8, 0]]);
  });
});

describe('simplifyDebts', () => {
  test('a chain A->B->C collapses to one payment A->C', () => {
    // A owes B 100, B owes C 100  =>  net: A -100, B 0, C +100
    const transfers = simplifyDebts(new Map([[1, -100], [2, 0], [3, 100]]));
    assert.deepEqual(transfers, [{ from: 1, to: 3, amountPaise: 100 }]);
  });

  test('nothing to do when everyone is settled', () => {
    assert.deepEqual(simplifyDebts(new Map([[1, 0], [2, 0]])), []);
  });

  test('random groups: settles everyone exactly, in at most n - 1 transfers', () => {
    for (let round = 0; round < 500; round++) {
      const n = 2 + Math.floor(Math.random() * 15);
      const ids = Array.from({ length: n }, (_, i) => i + 1);
      const expenses = Array.from({ length: Math.floor(Math.random() * 30) }, () => {
        const payer = ids[Math.floor(Math.random() * n)];
        const shares = {};
        for (const id of ids) if (Math.random() < 0.6) shares[id] = Math.floor(Math.random() * 100_000);
        return expense(payer, shares);
      });
      const balances = computeBalances(ids, expenses, []);
      assert.equal([...balances.values()].reduce((a, b) => a + b, 0), 0, 'balances sum to zero');

      const transfers = simplifyDebts(balances);
      assert.ok(transfers.length <= n - 1, `${transfers.length} transfers for ${n} people`);
      assert.ok(transfers.every((t) => t.amountPaise > 0 && t.from !== t.to));
      assert.ok([...applyTransfers(balances, transfers).values()].every((v) => v === 0));
    }
  });
});
