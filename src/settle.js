// Balances and debt simplification.
//
// A member's balance = what they paid for others - what others paid for them, adjusted by
// settlements. Positive: the group owes them. Negative: they owe the group. All balances
// always sum to exactly 0 because every paisa paid is also a paisa owed.

/**
 * @param {number[]} memberIds
 * @param {{paidBy:number, shares: Map<number, number>}[]} expenses
 * @param {{from:number, to:number, amountPaise:number}[]} settlements
 * @returns {Map<number, number>} member id -> net balance in paise
 */
export function computeBalances(memberIds, expenses, settlements) {
  const balances = new Map(memberIds.map((id) => [id, 0]));
  const add = (id, delta) => balances.set(id, (balances.get(id) ?? 0) + delta);
  for (const expense of expenses) {
    for (const [memberId, share] of expense.shares) {
      add(expense.paidBy, share);
      add(memberId, -share);
    }
  }
  for (const s of settlements) {
    add(s.from, s.amountPaise); // paying back reduces what you owe
    add(s.to, -s.amountPaise);
  }
  return balances;
}

/**
 * Greedy minimum cash flow: repeatedly let the biggest debtor pay the biggest creditor as much as
 * possible. Each step zeroes at least one person, so n people need at most n - 1 transfers,
 * instead of one transfer per expense.
 *
 * (Finding the true minimum number of transfers is NP-hard (it reduces to subset sum), so
 * every real app uses this greedy approach.)
 *
 * @returns {{from:number, to:number, amountPaise:number}[]}
 */
export function simplifyDebts(balances) {
  const creditors = [];
  const debtors = [];
  for (const [id, amount] of balances) {
    if (amount > 0) creditors.push({ id, amount });
    if (amount < 0) debtors.push({ id, amount: -amount });
  }
  const largestFirst = (a, b) => b.amount - a.amount || a.id - b.id;
  const transfers = [];
  while (creditors.length && debtors.length) {
    creditors.sort(largestFirst);
    debtors.sort(largestFirst);
    const creditor = creditors[0];
    const debtor = debtors[0];
    const amount = Math.min(creditor.amount, debtor.amount);
    transfers.push({ from: debtor.id, to: creditor.id, amountPaise: amount });
    creditor.amount -= amount;
    debtor.amount -= amount;
    if (creditor.amount === 0) creditors.shift();
    if (debtor.amount === 0) debtors.shift();
  }
  return transfers;
}
