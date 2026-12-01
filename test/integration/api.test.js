// API tests against a real HTTP server on a random port with a fresh in-memory database per test.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createApp } from '../../src/app.js';
import { openDatabase } from '../../src/db.js';

let server;
let repo;
let base;

beforeEach(async () => {
  repo = openDatabase(':memory:');
  server = createApp(repo).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  repo.close();
});

async function call(method, path, body, rawBody) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { status: response.status, headers: response.headers, ...(await response.json()) };
}

async function tripGroup() {
  const { data } = await call('POST', '/groups', { name: 'Goa trip', members: ['Sneha', 'Riya', 'Arjun'] });
  const [sneha, riya, arjun] = data.members.map((m) => m.id);
  return { group: data, sneha, riya, arjun };
}

describe('groups', () => {
  test('creates a group and returns members at zero balance', async () => {
    const res = await call('POST', '/groups', { name: '  Flatmates ', members: ['A', 'B'] });
    assert.equal(res.status, 201);
    assert.equal(res.success, true);
    assert.equal(res.data.name, 'Flatmates');
    assert.deepEqual(res.data.members.map((m) => m.balance), ['0.00', '0.00']);
  });

  for (const [label, body, message] of [
    ['missing name', { members: ['A', 'B'] }, 'group name is required'],
    ['one member', { name: 'x', members: ['A'] }, 'a group needs at least 2 members'],
    ['duplicate members (case-insensitive)', { name: 'x', members: ['Asha', 'asha'] }, 'member names must be unique'],
    ['name too long', { name: 'x'.repeat(81), members: ['A', 'B'] }, 'group name must be at most 80 characters'],
    ['non-string member', { name: 'x', members: ['A', 42] }, 'member name is required'],
  ]) {
    test(`400 for ${label}`, async () => {
      const res = await call('POST', '/groups', body);
      assert.equal(res.status, 400);
      assert.equal(res.success, false);
      assert.equal(res.error, message);
    });
  }

  test('404 for an unknown group, 400 for a non-numeric id', async () => {
    assert.equal((await call('GET', '/groups/999')).status, 404);
    assert.equal((await call('GET', '/groups/abc')).error, 'group id must be a valid id');
  });
});

describe('expenses', () => {
  test('equal split updates balances and suggests who pays whom', async () => {
    const { group, sneha } = await tripGroup();
    const res = await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Dinner', amount: '900', paidBy: sneha, split: { type: 'equal' },
    });
    assert.equal(res.status, 201);
    assert.deepEqual(res.data.members.map((m) => m.balance), ['600.00', '-300.00', '-300.00']);
    assert.equal(res.data.suggestions.length, 2);
    assert.ok(res.data.suggestions.every((s) => s.to === sneha && s.amount === '300.00'));
  });

  test('₹100 split three ways stores 33.34 + 33.33 + 33.33', async () => {
    const { group, sneha } = await tripGroup();
    const res = await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Chai', amount: 100, paidBy: sneha, split: { type: 'equal' },
    });
    assert.deepEqual(Object.values(res.data.expenses[0].shares), ['33.34', '33.33', '33.33']);
  });

  test('exact and percent splits', async () => {
    const { group, sneha, riya, arjun } = await tripGroup();
    await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Hotel', amount: '3000', paidBy: riya,
      split: { type: 'exact', shares: { [sneha]: '1000', [riya]: '500', [arjun]: '1500' } },
    });
    const res = await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Cab', amount: '1000', paidBy: arjun,
      split: { type: 'percent', shares: { [sneha]: 50, [arjun]: 50 } },
    });
    // Sneha: -1000 - 500 = -1500 · Riya: +2500 · Arjun: -1500 + 500 = -1000
    assert.deepEqual(res.data.members.map((m) => m.balance), ['-1500.00', '2500.00', '-1000.00']);
  });

  test('rejects a payer from another group', async () => {
    const first = await tripGroup();
    const other = await tripGroup();
    const res = await call('POST', `/groups/${first.group.id}/expenses`, {
      description: 'x', amount: '10', paidBy: other.sneha, split: { type: 'equal' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.error, 'paidBy must be members of this group');
  });

  for (const [label, patch, message] of [
    ['negative amount', { amount: '-50' }, 'amount must be a positive amount with at most 2 decimals'],
    ['three decimals', { amount: '10.999' }, 'amount must be a positive amount with at most 2 decimals'],
    ['unknown split type', { split: { type: 'magic' } }, "split.type must be 'equal', 'exact' or 'percent'"],
    ['exact shares not adding up', { split: { type: 'exact', shares: { 1: '5' } } }, 'exact shares add up to ₹5.00, expected ₹100.00'],
    ['empty description', { description: '   ' }, 'description is required'],
    ['missing split', { split: undefined }, 'split is required'],
  ]) {
    test(`400 for ${label}`, async () => {
      const { group, sneha } = await tripGroup();
      const body = { description: 'Snacks', amount: '100', paidBy: sneha, split: { type: 'equal' }, ...patch };
      const res = await call('POST', `/groups/${group.id}/expenses`, body);
      assert.equal(res.status, 400);
      assert.equal(res.error, message);
    });
  }

  test('a failed expense leaves no half-written rows behind', async () => {
    const { group, sneha } = await tripGroup();
    await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Bad', amount: '100', paidBy: sneha,
      split: { type: 'percent', shares: { [sneha]: 100, 999: 0 } },
    });
    const res = await call('GET', `/groups/${group.id}`);
    assert.equal(res.data.expenses.length, 0);
  });

  test('deleting an expense restores balances; deleting twice is 404', async () => {
    const { group, sneha } = await tripGroup();
    const added = await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Lunch', amount: '300', paidBy: sneha, split: { type: 'equal' },
    });
    const id = added.data.expenses[0].id;
    const res = await call('DELETE', `/groups/${group.id}/expenses/${id}`);
    assert.deepEqual(res.data.members.map((m) => m.balance), ['0.00', '0.00', '0.00']);
    assert.equal((await call('DELETE', `/groups/${group.id}/expenses/${id}`)).status, 404);
  });

  test('cannot delete another group\'s expense through this group', async () => {
    const a = await tripGroup();
    const b = await tripGroup();
    const added = await call('POST', `/groups/${b.group.id}/expenses`, {
      description: 'x', amount: '30', paidBy: b.sneha, split: { type: 'equal' },
    });
    const res = await call('DELETE', `/groups/${a.group.id}/expenses/${added.data.expenses[0].id}`);
    assert.equal(res.status, 404);
  });
});

describe('settlements', () => {
  test('paying every suggestion settles the group', async () => {
    const { group, sneha, riya } = await tripGroup();
    await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Dinner', amount: '900', paidBy: sneha, split: { type: 'equal' },
    });
    await call('POST', `/groups/${group.id}/expenses`, {
      description: 'Boat', amount: '600', paidBy: riya, split: { type: 'equal' },
    });
    let state = (await call('GET', `/groups/${group.id}`)).data;
    for (const s of state.suggestions) {
      state = (await call('POST', `/groups/${group.id}/settlements`, s)).data;
    }
    assert.deepEqual(state.suggestions, []);
    assert.ok(state.members.every((m) => m.balance === '0.00'));
  });

  test('rejects paying yourself', async () => {
    const { group, sneha } = await tripGroup();
    const res = await call('POST', `/groups/${group.id}/settlements`, { from: sneha, to: sneha, amount: '5' });
    assert.equal(res.error, 'cannot settle with yourself');
  });
});

describe('robustness and security', () => {
  test('malformed JSON is a clean 400', async () => {
    const res = await call('POST', '/groups', undefined, '{"name": ');
    assert.equal(res.status, 400);
    assert.equal(res.error, 'request body is not valid JSON');
  });

  test('oversized body is rejected with 413', async () => {
    const res = await call('POST', '/groups', { name: 'x', members: ['a'.repeat(20_000), 'b'] });
    assert.equal(res.status, 413);
  });

  test('SQL injection attempts are stored as plain text', async () => {
    const evil = "Robert'); DROP TABLE groups;--";
    const res = await call('POST', '/groups', { name: evil, members: ['A', 'B'] });
    assert.equal(res.data.name, evil);
    assert.equal((await call('GET', `/groups/${res.data.id}`)).data.name, evil);
  });

  test('security headers are set and the framework is not advertised', async () => {
    const res = await call('GET', '/health');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('unknown API routes return the JSON envelope', async () => {
    const res = await call('GET', '/nope');
    assert.equal(res.status, 404);
    assert.deepEqual([res.success, res.data, res.error], [false, null, 'route not found']);
  });
});
