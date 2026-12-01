// SQLite storage via Node's built-in node:sqlite. Every query uses ? placeholders: user input is
// never concatenated into SQL, which rules out SQL injection.

import { DatabaseSync } from 'node:sqlite';
import { NotFoundError } from './errors.js';

const SCHEMA = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS groups (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS members (
    id        INTEGER PRIMARY KEY,
    group_id  INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    name      TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    UNIQUE (group_id, name)
  );
  CREATE TABLE IF NOT EXISTS expenses (
    id            INTEGER PRIMARY KEY,
    group_id      INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    description   TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 120),
    amount_paise  INTEGER NOT NULL CHECK (amount_paise > 0),
    paid_by       INTEGER NOT NULL REFERENCES members(id),
    split_type    TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'percent')),
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS expense_shares (
    expense_id   INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    member_id    INTEGER NOT NULL REFERENCES members(id),
    share_paise  INTEGER NOT NULL CHECK (share_paise >= 0),
    PRIMARY KEY (expense_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS settlements (
    id            INTEGER PRIMARY KEY,
    group_id      INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    from_member   INTEGER NOT NULL REFERENCES members(id),
    to_member     INTEGER NOT NULL REFERENCES members(id),
    amount_paise  INTEGER NOT NULL CHECK (amount_paise > 0),
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (from_member <> to_member)
  );
  CREATE INDEX IF NOT EXISTS idx_expenses_group ON expenses(group_id);
  CREATE INDEX IF NOT EXISTS idx_settlements_group ON settlements(group_id);
`;

export function openDatabase(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return createRepository(db);
}

function createRepository(db) {
  /** Run fn inside BEGIN/COMMIT; any throw rolls everything back. */
  const transaction = (fn) => {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const stmt = {
    insertGroup: db.prepare('INSERT INTO groups (name) VALUES (?)'),
    insertMember: db.prepare('INSERT INTO members (group_id, name) VALUES (?, ?)'),
    group: db.prepare('SELECT id, name, created_at AS createdAt FROM groups WHERE id = ?'),
    members: db.prepare('SELECT id, name FROM members WHERE group_id = ? ORDER BY id'),
    insertExpense: db.prepare(
      `INSERT INTO expenses (group_id, description, amount_paise, paid_by, split_type)
       VALUES (?, ?, ?, ?, ?)`,
    ),
    insertShare: db.prepare(
      'INSERT INTO expense_shares (expense_id, member_id, share_paise) VALUES (?, ?, ?)',
    ),
    expenses: db.prepare(
      `SELECT id, description, amount_paise AS amountPaise, paid_by AS paidBy,
              split_type AS splitType, created_at AS createdAt
       FROM expenses WHERE group_id = ? ORDER BY id`,
    ),
    sharesForGroup: db.prepare(
      `SELECT s.expense_id AS expenseId, s.member_id AS memberId, s.share_paise AS sharePaise
       FROM expense_shares s JOIN expenses e ON e.id = s.expense_id
       WHERE e.group_id = ?`,
    ),
    deleteExpense: db.prepare('DELETE FROM expenses WHERE id = ? AND group_id = ?'),
    insertSettlement: db.prepare(
      'INSERT INTO settlements (group_id, from_member, to_member, amount_paise) VALUES (?, ?, ?, ?)',
    ),
    settlements: db.prepare(
      `SELECT id, from_member AS "from", to_member AS "to", amount_paise AS amountPaise,
              created_at AS createdAt
       FROM settlements WHERE group_id = ? ORDER BY id`,
    ),
  };

  return {
    createGroup(name, memberNames) {
      return transaction(() => {
        const groupId = Number(stmt.insertGroup.run(name).lastInsertRowid);
        for (const memberName of memberNames) stmt.insertMember.run(groupId, memberName);
        return groupId;
      });
    },

    /** Whole group in 5 queries regardless of size (no N+1 query per expense). */
    getGroup(groupId) {
      const group = stmt.group.get(groupId);
      if (!group) throw new NotFoundError('group');
      const sharesByExpense = new Map();
      for (const row of stmt.sharesForGroup.all(groupId)) {
        if (!sharesByExpense.has(row.expenseId)) sharesByExpense.set(row.expenseId, new Map());
        sharesByExpense.get(row.expenseId).set(row.memberId, row.sharePaise);
      }
      return {
        ...group,
        members: stmt.members.all(groupId).map((m) => ({ ...m })),
        expenses: stmt.expenses.all(groupId).map((e) => ({
          ...e,
          shares: sharesByExpense.get(e.id) ?? new Map(),
        })),
        settlements: stmt.settlements.all(groupId).map((s) => ({ ...s })),
      };
    },

    addExpense(groupId, { description, amountPaise, paidBy, splitType, shares }) {
      return transaction(() => {
        const expenseId = Number(
          stmt.insertExpense.run(groupId, description, amountPaise, paidBy, splitType)
            .lastInsertRowid,
        );
        for (const [memberId, share] of shares) stmt.insertShare.run(expenseId, memberId, share);
        return expenseId;
      });
    },

    deleteExpense(groupId, expenseId) {
      if (stmt.deleteExpense.run(expenseId, groupId).changes === 0) {
        throw new NotFoundError('expense');
      }
    },

    addSettlement(groupId, from, to, amountPaise) {
      return Number(stmt.insertSettlement.run(groupId, from, to, amountPaise).lastInsertRowid);
    },

    close() {
      db.close();
    },
  };
}
