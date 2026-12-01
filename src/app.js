import express from 'express';
import { fileURLToPath } from 'node:url';
import { ValidationError } from './errors.js';
import { formatPaise, splitEqual, splitExact, splitPercent, toPaise } from './money.js';
import { computeBalances, simplifyDebts } from './settle.js';
import { LIMITS, memberNames, requireId, requireMembers, requireText } from './validate.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data, error: null });

/** Plain JSON view of a group: money as "123.45" strings, balances and suggestions included. */
function present(group) {
  const balances = computeBalances(
    group.members.map((m) => m.id),
    group.expenses,
    group.settlements,
  );
  return {
    id: group.id,
    name: group.name,
    members: group.members.map((m) => ({ ...m, balance: formatPaise(balances.get(m.id)) })),
    expenses: group.expenses.map((e) => ({
      id: e.id,
      description: e.description,
      amount: formatPaise(e.amountPaise),
      paidBy: e.paidBy,
      splitType: e.splitType,
      shares: Object.fromEntries([...e.shares].map(([id, p]) => [id, formatPaise(p)])),
    })),
    settlements: group.settlements.map((s) => ({ ...s, amount: formatPaise(s.amountPaise) })),
    suggestions: simplifyDebts(balances).map((t) => ({
      from: t.from,
      to: t.to,
      amount: formatPaise(t.amountPaise),
    })),
  };
}

function buildShares(split, amountPaise, members) {
  if (!split || typeof split !== 'object') throw new ValidationError('split is required');
  switch (split.type) {
    case 'equal': {
      const ids = (split.members ?? members.map((m) => m.id)).map((id) => requireId(id, 'split member'));
      requireMembers(ids, members, 'split members');
      return splitEqual(amountPaise, [...new Set(ids)]);
    }
    case 'exact':
    case 'percent': {
      if (!split.shares || typeof split.shares !== 'object' || Array.isArray(split.shares)) {
        throw new ValidationError('split.shares must map member id to a value');
      }
      const ids = Object.keys(split.shares).map((id) => requireId(id, 'split member'));
      requireMembers(ids, members, 'split members');
      return split.type === 'exact'
        ? splitExact(amountPaise, split.shares)
        : splitPercent(amountPaise, split.shares);
    }
    default:
      throw new ValidationError("split.type must be 'equal', 'exact' or 'percent'");
  }
}

export function createApp(repo) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'",
    });
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(PUBLIC_DIR));

  app.get('/api/health', (req, res) => ok(res, { status: 'up' }));

  app.post('/api/groups', (req, res) => {
    const name = requireText(req.body?.name, 'group name', LIMITS.groupName);
    const id = repo.createGroup(name, memberNames(req.body?.members));
    ok(res, present(repo.getGroup(id)), 201);
  });

  app.get('/api/groups/:groupId', (req, res) => {
    ok(res, present(repo.getGroup(requireId(req.params.groupId, 'group id'))));
  });

  app.post('/api/groups/:groupId/expenses', (req, res) => {
    const groupId = requireId(req.params.groupId, 'group id');
    const group = repo.getGroup(groupId);
    const body = req.body ?? {};
    const description = requireText(body.description, 'description', LIMITS.description);
    const amountPaise = toPaise(body.amount);
    const paidBy = requireId(body.paidBy, 'paidBy');
    requireMembers([paidBy], group.members, 'paidBy');
    const shares = buildShares(body.split, amountPaise, group.members);
    repo.addExpense(groupId, { description, amountPaise, paidBy, splitType: body.split.type, shares });
    ok(res, present(repo.getGroup(groupId)), 201);
  });

  app.delete('/api/groups/:groupId/expenses/:expenseId', (req, res) => {
    const groupId = requireId(req.params.groupId, 'group id');
    repo.deleteExpense(groupId, requireId(req.params.expenseId, 'expense id'));
    ok(res, present(repo.getGroup(groupId)));
  });

  app.post('/api/groups/:groupId/settlements', (req, res) => {
    const groupId = requireId(req.params.groupId, 'group id');
    const group = repo.getGroup(groupId);
    const from = requireId(req.body?.from, 'from');
    const to = requireId(req.body?.to, 'to');
    if (from === to) throw new ValidationError('cannot settle with yourself');
    requireMembers([from, to], group.members, 'from and to');
    repo.addSettlement(groupId, from, to, toPaise(req.body?.amount));
    ok(res, present(repo.getGroup(groupId)), 201);
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ success: false, data: null, error: 'route not found' });
  });

  // Central error handler: known errors keep their message, anything else is logged and hidden.
  app.use((error, req, res, _next) => {
    const isBadJson = error.type === 'entity.parse.failed';
    const isTooLarge = error.type === 'entity.too.large';
    const status = isBadJson ? 400 : isTooLarge ? 413 : (error.status ?? 500);
    if (status >= 500) console.error(error);
    const message =
      status >= 500
        ? 'something went wrong'
        : isBadJson
          ? 'request body is not valid JSON'
          : isTooLarge
            ? 'request body is too large'
            : error.message;
    res.status(status).json({ success: false, data: null, error: message });
  });

  return app;
}
