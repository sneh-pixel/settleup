import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ValidationError } from '../../src/errors.js';
import {
  formatPaise, splitEqual, splitExact, splitPercent, toBasisPoints, toPaise,
} from '../../src/money.js';

const sum = (map) => [...map.values()].reduce((a, b) => a + b, 0);

describe('toPaise', () => {
  for (const [input, expected] of [
    ['1250.5', 125050], ['1250.50', 125050], ['0.01', 1], [' 99 ', 9900], [1250.5, 125050], ['100', 10000],
  ]) {
    test(`${JSON.stringify(input)} -> ${expected}`, () => assert.equal(toPaise(input), expected));
  }

  test('0.1 + 0.2 is exactly 0.3 in paise (no floating point drift)', () => {
    assert.equal(toPaise('0.1') + toPaise('0.2'), toPaise('0.3'));
  });

  for (const bad of ['-5', '0', '0.00', '1.234', 'abc', '', '1e5', '1,000', null, undefined, {}, NaN, '100000001']) {
    test(`rejects ${JSON.stringify(bad) ?? String(bad)}`, () => {
      assert.throws(() => toPaise(bad), ValidationError);
    });
  }
});

describe('formatPaise', () => {
  test('pads paise and keeps the sign', () => {
    assert.equal(formatPaise(125005), '1250.05');
    assert.equal(formatPaise(-7), '-0.07');
    assert.equal(formatPaise(0), '0.00');
  });
});

describe('splitEqual', () => {
  test('₹100 three ways is 33.34 + 33.33 + 33.33', () => {
    assert.deepEqual([...splitEqual(10000, [3, 1, 2])], [[1, 3334], [2, 3333], [3, 3333]]);
  });

  test('shares always add up to the total (1,000 random cases)', () => {
    for (let i = 0; i < 1000; i++) {
      const total = 1 + Math.floor(Math.random() * 10_000_000);
      const people = Array.from({ length: 1 + Math.floor(Math.random() * 12) }, (_, k) => k + 1);
      const shares = splitEqual(total, people);
      assert.equal(sum(shares), total);
      const values = [...shares.values()];
      assert.ok(Math.max(...values) - Math.min(...values) <= 1, 'shares differ by at most 1 paisa');
    }
  });

  test('needs at least one member', () => {
    assert.throws(() => splitEqual(100, []), /at least one/);
  });
});

describe('splitExact', () => {
  test('accepts shares that add up', () => {
    assert.deepEqual([...splitExact(30000, { 1: '100', 2: '200.00' })], [[1, 10000], [2, 20000]]);
  });

  test('rejects shares that are off by one paisa', () => {
    assert.throws(() => splitExact(30000, { 1: '100', 2: '199.99' }), /add up to ₹299.99, expected ₹300.00/);
  });
});

describe('splitPercent', () => {
  test('uses largest remainder so ₹100 at 33.33/33.33/33.34 is exact', () => {
    const shares = splitPercent(10000, { 1: '33.33', 2: '33.33', 3: '33.34' });
    assert.equal(sum(shares), 10000);
    assert.deepEqual([...shares], [[1, 3333], [2, 3333], [3, 3334]]);
  });

  test('leftover paise go to the largest remainders', () => {
    // ₹0.10 at 50/25/25 = 5, 2.5, 2.5 paise -> 5 + 3 + 2 (tie broken by lower id)
    assert.deepEqual([...splitPercent(10, { 1: 50, 2: 25, 3: 25 })], [[1, 5], [2, 3], [3, 2]]);
  });

  test('random percentage splits always sum to the total', () => {
    for (let i = 0; i < 500; i++) {
      const total = 1 + Math.floor(Math.random() * 5_000_000);
      const a = Math.floor(Math.random() * 10_001);
      const b = Math.floor(Math.random() * (10_001 - a));
      const pct = (bp) => (bp / 100).toFixed(2);
      const shares = splitPercent(total, { 1: pct(a), 2: pct(b), 3: pct(10_000 - a - b) });
      assert.equal(sum(shares), total);
    }
  });

  test('rejects percentages that do not total 100', () => {
    assert.throws(() => splitPercent(100, { 1: 50, 2: 49.99 }), /99.99%/);
  });

  test('rejects malformed percentages', () => {
    assert.throws(() => toBasisPoints('12.345'), ValidationError);
    assert.throws(() => toBasisPoints('-1'), ValidationError);
  });
});
