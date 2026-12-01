# SettleUp: test plan

## 1. Scope and risks

The worst possible bug in a money app is **a wrong amount**. The second worst is **data that's
half saved**. Testing effort is weighted toward those two risks.

| Risk | Impact | Where it's tested |
|---|---|---|
| Rounding makes shares not add up to the bill | Users lose trust immediately | unit: `money.test.js` (property tests) |
| Floating-point drift over many expenses | Balances off by paise | unit: `0.1 + 0.2` case; integer paise everywhere |
| Suggested payments don't actually settle the group | Core feature broken | unit: 500 random groups; API: "paying every suggestion settles the group" |
| Bad input accepted (negative, 3 decimals, other group's member) | Corrupt data | API: table-driven 400 cases |
| Partial writes on failure | Orphan rows, wrong balances | integration: `db.test.js` forces an FK failure mid-transaction |
| SQL injection | Data loss | API: stores `'); DROP TABLE groups;--` as text |
| XSS via member names | Account takeover on shared links | e2e: `<img src=x onerror=alert(1)>` as a name; asserts no dialog and no `<img>` |
| Cross-group access | Privacy | API: deleting group B's expense via group A returns 404 |
| Mobile layout breaks | Most users are on phones | e2e: every journey also runs on a Pixel 7 profile |

## 2. Approach

- **Test pyramid**: many fast unit tests, fewer API tests, a handful of browser journeys.
- **Property-based checks** for maths: instead of a few hand-picked examples, generate thousands
  of random inputs and assert invariants that must always hold:
  - equal-split shares sum to the total and differ by at most 1 paisa
  - percentage-split shares sum to the total
  - balances in any group sum to exactly 0
  - suggested transfers bring everyone to exactly 0, using at most n - 1 transfers
- **Equivalence partitioning and boundary values** for amounts: `0.01` (min), `0`, `-5`,
  `1.234`, `1e5`, `1,000`, `100000001` (over max), empty, `null`, non-strings.
- **Isolation**: every API test gets a fresh in-memory database and its own server on a random
  port; e2e runs start a fresh server with `DB_PATH=:memory:`. No test depends on another.
- **Deterministic waits only**: Playwright's auto-waiting `expect`, never `sleep`.

## 3. Test-case matrix (selected)

| ID | Area | Case | Input | Expected | Layer |
|---|---|---|---|---|---|
| M-01 | Money | Smallest amount | `"0.01"` | 1 paisa | unit |
| M-02 | Money | Too many decimals | `"10.999"` | 400, "at most 2 decimals" | unit, API, e2e |
| M-03 | Money | Uneven equal split | ₹100 ÷ 3 | 33.34, 33.33, 33.33 | unit, API |
| M-04 | Money | Percent rounding | ₹0.10 at 50/25/25 | 5, 3, 2 paise | unit |
| M-05 | Money | Percent ≠ 100 | 60% + 30% | 400, "add up to 90%" | unit, e2e |
| M-06 | Money | Exact off by 1 paisa | 100 + 199.99 of 300 | 400 with both totals | unit |
| G-01 | Groups | Single member | `["A"]` | 400 | API |
| G-02 | Groups | Duplicate names, different case | `Asha`, `asha` | 400 | API |
| G-03 | Groups | Unknown / non-numeric id | `999`, `abc` | 404 / 400 | API |
| E-01 | Expenses | Payer from another group | | 400 | API |
| E-02 | Expenses | Delete twice | | 200 then 404 | API |
| E-03 | Expenses | Delete restores balances | | all `0.00` | API, e2e |
| S-01 | Settle | Pay every suggestion | 2 expenses, 3 people | no suggestions left | API, e2e |
| S-02 | Settle | Pay yourself | from = to | 400 | API |
| X-01 | Security | Malformed JSON | `{"name": ` | 400 JSON envelope, no stack trace | API |
| X-02 | Security | 20 KB body | | 413 | API |
| X-03 | Security | SQL injection string | | stored verbatim | API |
| X-04 | Security | XSS in member name | `<img onerror>` | rendered as text | e2e |
| U-01 | UX | Reload group page | | data still there | e2e |
| U-02 | UX | Invalid amount | | error toast, form keeps its values | e2e |
| U-03 | UX | Dead link | `#/groups/999999` | toast + back to home | e2e |

## 4. Bugs found by the tests and CI

| # | Found by | Symptom | Root cause | Fix |
|---|---|---|---|---|
| 1 | e2e (first run, 12 of 14 failing) | Creating a group returned 201, but the page bounced back to home | The DOM helper did `Object.assign(node, { dataset })`. `dataset` is a getter-only property, so assigning it threw `TypeError`; the router caught it and redirected | Copy into `node.dataset` instead of replacing it; aria attributes are now set with `setAttribute`. API tests could never catch this; only a real browser could |
| 2 | coverage report | The transaction rollback path was never executed | The "no half-written rows" API test was rejected by validation *before* the transaction began | Added `db.test.js`, which inserts a share for a non-existent member so the FK fails mid-transaction, and asserts the expense row is gone too |

| 3 | CI (flaky e2e, mobile only, passed locally) | "Full journey" timed out clicking "Mark paid" | Test bug, not app bug: `count()` doesn't wait, so the loop read the button count before the page re-rendered and then waited on a button that was about to disappear | Loop over the initial count and assert `toHaveCount(remaining - 1)` after each click, so every step waits for the re-render. Verified with 140/140 runs (`--repeat-each=10 --workers=6`) |

## 5. Exit criteria (all met)

- [x] All unit, integration and e2e tests pass
- [x] ≥ 90% line coverage on `src/` (actual 98.6%)
- [x] 5 consecutive e2e runs with no flaky failures (70 of 70)
- [x] No open bugs in money calculation or data integrity
