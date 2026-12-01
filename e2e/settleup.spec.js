import { expect, test } from '@playwright/test';

async function createGroup(page, name, members) {
  await page.goto('/');
  await page.getByLabel('Group name').fill(name);
  await page.getByLabel(/Members/).fill(members);
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function addExpense(page, { description, amount, paidBy }) {
  await page.getByLabel('Description').fill(description);
  await page.getByLabel('Amount (₹)').fill(amount);
  await page.getByLabel('Paid by').selectOption({ label: paidBy });
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.locator('#toast')).toHaveText('Expense added');
}

test('full journey: create group, add expenses, settle up', async ({ page }) => {
  await createGroup(page, 'Goa trip', 'Sneha, Riya, Arjun');

  await addExpense(page, { description: 'Dinner', amount: '900', paidBy: 'Sneha' });
  await expect(page.getByTestId('balance-Sneha')).toContainText('gets back ₹600.00');
  await expect(page.getByTestId('balance-Riya')).toContainText('owes ₹300.00');

  await addExpense(page, { description: 'Boat ride', amount: '600', paidBy: 'Riya' });
  const suggestions = page.locator('#suggestions li');
  await expect(suggestions).toHaveCount(2);

  // Pay every suggestion; the group should end fully settled. Wait for the button count to
  // drop after each click: count() doesn't wait, so reading it before the re-render finished
  // made this test flaky (it clicked a button that was about to disappear).
  const markPaid = page.getByRole('button', { name: 'Mark paid' });
  for (let remaining = await markPaid.count(); remaining > 0; remaining--) {
    await markPaid.first().click();
    await expect(markPaid).toHaveCount(remaining - 1);
  }
  await expect(page.locator('#suggestions')).toContainText('Everyone is settled up');
  for (const name of ['Sneha', 'Riya', 'Arjun']) {
    await expect(page.getByTestId(`balance-${name}`)).toContainText('settled');
  }
});

test('the group page survives a reload (state lives on the server and in the URL)', async ({ page }) => {
  await createGroup(page, 'Flat 4B', 'Asha, Dev');
  await addExpense(page, { description: 'Groceries', amount: '450.50', paidBy: 'Dev' });
  await page.reload();
  await expect(page.getByTestId('balance-Dev')).toContainText('gets back ₹225.25');
  await expect(page.locator('#expenses')).toContainText('Groceries');
});

test('percentage split that does not total 100% shows a clear error', async ({ page }) => {
  await createGroup(page, 'Office lunch', 'Meera, Kabir');
  await page.getByLabel('Description').fill('Pizza');
  await page.getByLabel('Amount (₹)').fill('1000');
  await page.getByLabel('Percentages').check();
  await page.locator('.split-row').filter({ hasText: 'Meera' }).locator('input').fill('60');
  await page.locator('.split-row').filter({ hasText: 'Kabir' }).locator('input').fill('30');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.locator('#toast')).toHaveText('percentages add up to 90%, expected 100%');
  await expect(page.locator('#expenses')).toContainText('No expenses yet');
});

test('invalid amounts are rejected without losing the form', async ({ page }) => {
  await createGroup(page, 'Weekend', 'Ira, Om');
  await page.getByLabel('Description').fill('Movie');
  await page.getByLabel('Amount (₹)').fill('12.345');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.locator('#toast')).toHaveText(/at most 2 decimals/);
  await expect(page.getByLabel('Description')).toHaveValue('Movie');
});

test('deleting an expense puts balances back', async ({ page }) => {
  await createGroup(page, 'Cab pool', 'Nia, Raj');
  await addExpense(page, { description: 'Airport cab', amount: '800', paidBy: 'Nia' });
  await page.getByRole('button', { name: 'Delete Airport cab' }).click();
  await expect(page.getByTestId('balance-Nia')).toContainText('settled');
});

test('HTML in names is shown as text, never executed (XSS)', async ({ page }) => {
  let dialogOpened = false;
  page.on('dialog', async (dialog) => {
    dialogOpened = true;
    await dialog.dismiss();
  });
  const evil = '<img src=x onerror=alert(1)>';
  await createGroup(page, 'Security test', `${evil}, Normal`);
  await expect(page.getByTestId(`balance-${evil}`)).toContainText(evil);
  await expect(page.locator('#balances img')).toHaveCount(0);
  expect(dialogOpened).toBe(false);
});

test('unknown group link falls back to the home page with an error', async ({ page }) => {
  await page.goto('/#/groups/999999');
  await expect(page.locator('#toast')).toHaveText('group not found');
  await expect(page.getByRole('heading', { name: 'Start a group' })).toBeVisible();
});
