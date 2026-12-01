// Vanilla JS front end. All user-supplied text is inserted with textContent, never innerHTML,
// so a member named <img src=x onerror=alert(1)> shows up as harmless text (covered by an e2e test).

const $ = (selector) => document.querySelector(selector);
const TOAST_MS = 2800;
let group = null;

/** Build an element. `dataset` and `attrs` need special handling: dataset is a getter-only
 *  property (Object.assign can't replace it) and aria-* attributes are safest set directly. */
function el(tag, { dataset = {}, attrs = {}, ...props } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  Object.assign(node.dataset, dataset);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function toast(message, isError = false) {
  const box = $('#toast');
  box.textContent = message;
  box.className = `show${isError ? ' error' : ''}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { box.className = ''; }, TOAST_MS);
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Network error: is the server running?');
  }
  const payload = await response.json().catch(() => ({ error: 'Unexpected server response' }));
  if (!response.ok || !payload.success) throw new Error(payload.error ?? 'Request failed');
  return payload.data;
}

const nameOf = (id) => group.members.find((m) => m.id === id)?.name ?? '?';
const rupees = (amount) => `₹${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

function renderGroup() {
  $('#group-name').textContent = group.name;
  $('#group-link').textContent = location.href;

  $('#balances').replaceChildren(...group.members.map((m) => {
    const value = Number(m.balance);
    const label = value > 0 ? `gets back ${rupees(value)}` : value < 0 ? `owes ${rupees(-value)}` : 'settled';
    return el('li', { dataset: { testid: `balance-${m.name}` } },
      el('span', { textContent: m.name }),
      el('span', { className: value > 0 ? 'owed' : value < 0 ? 'owes' : 'muted', textContent: label }));
  }));

  const suggestions = group.suggestions.map((s) => el('li', {},
    el('span', { textContent: `${nameOf(s.from)} pays ${nameOf(s.to)} ${rupees(s.amount)}` }),
    el('button', {
      className: 'small', textContent: 'Mark paid',
      onclick: () => update(`/groups/${group.id}/settlements`, { method: 'POST', body: s }, 'Payment recorded'),
    })));
  $('#suggestions').replaceChildren(
    ...(suggestions.length ? suggestions : [el('li', { className: 'muted', textContent: 'Everyone is settled up 🎉' })]));

  $('#expenses').replaceChildren(...(group.expenses.length
    ? [...group.expenses].reverse().map((e) => el('li', {},
      el('span', { textContent: `${e.description}: ${rupees(e.amount)}, paid by ${nameOf(e.paidBy)} (${e.splitType})` }),
      el('button', {
        className: 'link', textContent: 'Delete', attrs: { 'aria-label': `Delete ${e.description}` },
        onclick: () => update(`/groups/${group.id}/expenses/${e.id}`, { method: 'DELETE' }, 'Expense deleted'),
      })))
    : [el('li', { className: 'muted', textContent: 'No expenses yet' })]));

  const paidBy = $('#paid-by');
  const previous = paidBy.value;
  paidBy.replaceChildren(...group.members.map((m) => el('option', { value: m.id, textContent: m.name })));
  if (previous) paidBy.value = previous;
  renderSplitInputs();
}

function renderSplitInputs() {
  const type = new FormData($('#add-expense')).get('splitType');
  $('#split-inputs').replaceChildren(...group.members.map((m) => {
    const input = type === 'equal'
      ? el('input', { type: 'checkbox', name: `m${m.id}`, checked: true })
      : el('input', { name: `m${m.id}`, inputmode: 'decimal', placeholder: type === 'exact' ? '0.00' : '%' });
    return el('label', { className: 'split-row' }, el('span', { textContent: m.name }), input);
  }));
}

function readSplit(form) {
  const type = form.get('splitType');
  if (type === 'equal') {
    return { type, members: group.members.filter((m) => form.get(`m${m.id}`) === 'on').map((m) => m.id) };
  }
  const shares = {};
  for (const m of group.members) {
    const value = String(form.get(`m${m.id}`) ?? '').trim();
    if (value && Number(value) !== 0) shares[m.id] = value;
  }
  return { type, shares };
}

async function update(path, options, message) {
  try {
    group = await api(path, options);
    renderGroup();
    toast(message);
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  }
}

async function route() {
  const match = location.hash.match(/^#\/groups\/(\d+)$/);
  $('#home').hidden = Boolean(match);
  $('#group').hidden = !match;
  if (!match) return;
  try {
    group = await api(`/groups/${match[1]}`);
    renderGroup();
  } catch (error) {
    toast(error.message, true);
    location.hash = '#/';
  }
}

$('#create-group').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const members = String(form.get('members')).split(',').map((s) => s.trim()).filter(Boolean);
  try {
    const created = await api('/groups', { method: 'POST', body: { name: form.get('name'), members } });
    event.target.reset();
    location.hash = `#/groups/${created.id}`;
  } catch (error) {
    toast(error.message, true);
  }
});

$('#add-expense').addEventListener('change', (event) => {
  if (event.target.name === 'splitType') renderSplitInputs();
});

$('#add-expense').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const body = {
    description: form.get('description'),
    amount: String(form.get('amount')).trim(),
    paidBy: Number(form.get('paidBy')),
    split: readSplit(form),
  };
  const added = await update(`/groups/${group.id}/expenses`, { method: 'POST', body }, 'Expense added');
  if (added) {
    event.target.querySelector('[name=description]').value = '';
    event.target.querySelector('[name=amount]').value = '';
  }
});

window.addEventListener('hashchange', route);
route();
