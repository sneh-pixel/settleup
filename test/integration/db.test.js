import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../../src/db.js';

test('a share for a non-existent member rolls back the whole expense', () => {
  const repo = openDatabase(':memory:');
  const groupId = repo.createGroup('Flat', ['A', 'B']);
  const [a] = repo.getGroup(groupId).members;

  // The expense row inserts fine, then the second share violates the foreign key.
  assert.throws(() => repo.addExpense(groupId, {
    description: 'Rent', amountPaise: 1000, paidBy: a.id, splitType: 'exact',
    shares: new Map([[a.id, 500], [9999, 500]]),
  }), /FOREIGN KEY/);

  assert.equal(repo.getGroup(groupId).expenses.length, 0, 'expense row was rolled back too');
  repo.close();
});

test('database CHECK constraints back up the API validation', () => {
  const repo = openDatabase(':memory:');
  assert.throws(() => repo.createGroup('', ['A', 'B']), /CHECK/);
  const groupId = repo.createGroup('Flat', ['A', 'B']);
  const [a, b] = repo.getGroup(groupId).members;
  assert.throws(() => repo.addSettlement(groupId, a.id, b.id, -5), /CHECK/);
  repo.close();
});
