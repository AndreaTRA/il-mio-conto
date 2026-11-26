import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountsUi } from '../public/accounts-ui.js';
import { emptyState } from '../public/model.js';
import * as Ledger from '../public/ledger.js';

const account = { id: '11111111-1111-4111-8111-111111111111', name: 'Fineco', openingCents: 200000, openingAt: '2026-01-01T09:00:00.000Z', currency: 'EUR', archived: false };
const payment = { id: '22222222-2222-4222-8222-222222222222', accountId: account.id, amountCents: -2550, occurredAt: '2026-01-02T09:00:00.000Z', merchant: 'Spesa', source: 'manual', voided: false };

test('account form edits the balance directly and preserves checkpoints for other changes', async t => {
  const original = Object.fromEntries(['document', 'location'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const elements = new Map(), listeners = new Map();
  let markup = '', state = Ledger.addTransaction(Ledger.setAccount(emptyState(), account), payment);
  function element(selector) {
    if (!elements.has(selector)) {
      const handlers = new Map(), label = {};
      elements.set(selector, {
        value: '', checked: false, readOnly: false, textContent: '', handlers,
        addEventListener: (type, callback) => handlers.set(type, callback),
        closest: () => label, focus() {}, replaceChildren() {}, reset() {},
        showModal() { this.open = true; }, close() { this.open = false; handlers.get('close')?.(); }
      });
    }
    return elements.get(selector);
  }
  try {
    globalThis.document = {
      body: { insertAdjacentHTML: (_position, html) => { markup = html; } },
      querySelector: element,
      addEventListener: (type, callback) => listeners.set(type, callback)
    };
    globalThis.location = { hash: '#conti' };
    createAccountsUi({ getState: () => state, getOwner: () => 'owner', persist: async next => { state = next; }, toast() {} });
    const open = async id => listeners.get('click')({ target: { closest: () => ({ dataset: { ledger: id ? 'edit-account' : 'new-account', id }, isConnected: true }) } });
    const save = async () => {
      await element('#bank-account-form').handlers.get('submit')({ preventDefault() {}, submitter: {} });
      assert.equal(element('#bank-error').textContent, '');
    };
    await t.test('existing balance accepts direct input without confirmation', async () => {
      await open(account.id);
      assert.equal(element('#bank-balance').value, '1974,50');
      assert.equal(element('#bank-balance').readOnly, false);
      assert.doesNotMatch(markup, /bank-reconcile|Ho verificato il saldo/);
      assert.match(markup, /id="bank-balance" type="text" inputmode="decimal"/);
      element('#bank-balance').value = '12567,42';
      await save();
      assert.equal(Ledger.accountBalance(state, account.id), 1256742);
      assert.deepEqual(state.transactions, [payment]);
      assert.notEqual(state.accounts[0].openingAt, account.openingAt);
    });
    await t.test('name and exclusion changes preserve the existing checkpoint', async () => {
      state = Ledger.addTransaction(Ledger.setAccount(emptyState(), account), payment);
      await open(account.id);
      element('#bank-name').value = 'Fineco personale';
      element('#bank-archived').checked = true;
      await save();
      assert.equal(state.accounts[0].openingAt, account.openingAt);
      assert.equal(state.accounts[0].openingCents, account.openingCents);
      assert.equal(state.accounts[0].name, 'Fineco personale');
      assert.equal(Ledger.accountBalance(state, account.id), 197450);
      assert.equal(Ledger.totalBalance(state), 0);
    });
    await t.test('a new account saves without confirmation', async () => {
      await open();
      element('#bank-name').value = 'Nuovo conto';
      element('#bank-balance').value = '100,50';
      element('#bank-archived').checked = false;
      await save();
      const created = state.accounts.find(item => item.name === 'Nuovo conto');
      assert.equal(Ledger.accountBalance(state, created.id), 10050);
    });
  } finally {
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
