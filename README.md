# SettleUp

**Split shared expenses with friends, then settle everything in the fewest payments.**
A full-stack Node.js + SQLite app built test-first, with an 80-test pyramid (unit, API, browser).

![SettleUp group page](docs/screenshot.png)

## Features

- Groups with members; expenses split **equally**, by **exact amounts**, or by **percentages**
- Live balances: who gets back money and who owes
- **Debt simplification**: n people settle in at most n - 1 payments (the screenshot settles 3
  expenses across 4 people in 3 transfers)
- "Mark paid" records a settlement and updates everything
- Shareable group links; works on mobile; light and dark mode

## Test pyramid

| Layer | Tool | Tests | What it proves |
|---|---|---:|---|
| Unit | `node:test` | 37 | money maths, rounding, debt simplification, including **2,000 randomised property checks** |
| API + DB integration | `node:test` + real HTTP + SQLite | 29 | every endpoint, validation errors, transaction rollback, SQL injection, security headers |
| End-to-end | Playwright | 7 × 2 devices | real user journeys in desktop and mobile Chrome, including an **XSS** check |

- **98.6% line coverage** on `src/` (`npm run test:coverage`)
- **Flakiness check**: `--repeat-each=5`, 70 of 70 e2e runs passed
- The e2e suite caught a real bug on its first run. The details are in [TEST_PLAN.md](TEST_PLAN.md#bugs-found-by-the-tests).

See **[TEST_PLAN.md](TEST_PLAN.md)** for the full test strategy, the test-case matrix and the bug log.

## Engineering decisions

| Problem | Decision |
|---|---|
| `0.1 + 0.2 !== 0.3` in floating point | All money is **integer paise**. Amounts are parsed from strings with a regex, never `parseFloat`. |
| ₹100 ÷ 3 doesn't divide evenly | Leftover paise go to specific members (33.34 + 33.33 + 33.33), so shares **always** sum to the total |
| Percent splits round badly | **Largest-remainder method** (the one used for allocating parliament seats) |
| Many IOUs between friends | **Greedy min-cash-flow**: biggest debtor pays biggest creditor; ≤ n - 1 transfers |
| Half-saved expense if a share insert fails | Expense + shares are written in one **SQLite transaction** |
| SQL injection | Only `?` placeholders in prepared statements, with a test that stores `'); DROP TABLE groups;--` |
| XSS | The front end only uses `textContent`, never `innerHTML`, plus a CSP header and an e2e test with a malicious name |
| Leaking internals | One error handler: 4xx errors return a clear message, 5xx return a generic one and log the details |
| Consistent API | Every response is `{ success, data, error }` |

## API

| Method | Path | Body |
|---|---|---|
| `POST` | `/api/groups` | `{ name, members: ["Sneha", "Riya"] }` |
| `GET` | `/api/groups/:id` | returns members with balances, expenses, settlements, suggestions |
| `POST` | `/api/groups/:id/expenses` | `{ description, amount: "1250.50", paidBy, split }` |
| `DELETE` | `/api/groups/:id/expenses/:expenseId` | |
| `POST` | `/api/groups/:id/settlements` | `{ from, to, amount }` |

`split` is one of:
`{ "type": "equal", "members": [1, 2] }`,
`{ "type": "exact", "shares": { "1": "400.00", "2": "850.50" } }`,
`{ "type": "percent", "shares": { "1": 60, "2": 40 } }`.

## Run it

Needs Node.js 22.13+ (uses the built-in `node:sqlite`, so there's no native database driver to install).

```bash
npm install
npm start                      # http://localhost:3000  (data in settleup.db)
npm test                       # unit + API tests
npm run test:coverage
npx playwright install chromium   # once
npm run test:e2e               # browser tests, desktop + mobile
```

## Project layout

```
src/      money.js  settle.js  db.js  validate.js  errors.js  app.js  server.js
public/   index.html  app.js  style.css        (vanilla JS, no build step)
test/     unit/  integration/
e2e/      settleup.spec.js                     (Playwright)
```

## What I'd do next
- User accounts, so groups aren't just "anyone with the link"
- Rate limiting on write endpoints
- Multi-currency with stored exchange rates
- Visual-regression screenshots in CI

MIT licensed.
