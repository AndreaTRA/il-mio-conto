/** Account balances are checkpoints plus subsequent movements, always in cents. */
export const MAX_CENTS = 100_000_000_000;
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export const isInstant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && value.slice(0, 4) >= '0001' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const cents = value => Number.isSafeInteger(value) && Math.abs(value) <= MAX_CENTS;

function validateCorrections(events, openingAt) {
  if (!Array.isArray(events)) throw new Error('Lo storico delle correzioni del saldo non è valido.');
  const ids = new Set();
  return events.map(event => {
    if (!event || !uuid(event.id) || ids.has(event.id) || !isInstant(event.effectiveAt) || !isInstant(event.recordedAt) ||
      event.effectiveAt > openingAt || event.effectiveAt > event.recordedAt || !Number.isSafeInteger(event.beforeCents) ||
      !cents(event.afterCents) || event.beforeCents === event.afterCents || !['manual', 'monthly'].includes(event.source)) {
      throw new Error('Una correzione del saldo non è valida.');
    }
    const { id, recordedAt, effectiveAt, beforeCents, afterCents, source } = event;
    ids.add(id);
    return { id, recordedAt, effectiveAt, beforeCents, afterCents, source };
  }).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id));
}

export function validateLedger(accounts, transactions) {
  if (!Array.isArray(accounts) || accounts.length > 100 || !Array.isArray(transactions) || transactions.length > 10000) throw new Error('Archivio dei conti non valido o troppo grande.');
  const ids = new Set();
  const cleanAccounts = accounts.map(account => {
    if (!account || !uuid(account.id) || ids.has(account.id) || typeof account.name !== 'string' || !account.name.trim() || [...account.name.trim()].length > 60 || !cents(account.openingCents) || !isInstant(account.openingAt) || account.currency !== 'EUR' || typeof account.archived !== 'boolean') throw new Error('Un conto non è valido. Usa un nome, un saldo in euro e una data validi.');
    ids.add(account.id);
    const balanceCorrections = account.balanceCorrections === undefined ? undefined : validateCorrections(account.balanceCorrections, account.openingAt);
    return { id: account.id, name: account.name.trim(), openingCents: account.openingCents, openingAt: account.openingAt, currency: 'EUR', archived: account.archived, ...(balanceCorrections === undefined ? {} : { balanceCorrections }) };
  }).sort((a, b) => a.id.localeCompare(b.id));
  const seen = new Set();
  const cleanTransactions = transactions.map(item => {
    if (!item || !uuid(item.id) || seen.has(item.id) || !ids.has(item.accountId) || !cents(item.amountCents) || item.amountCents === 0 || !isInstant(item.occurredAt) || typeof item.merchant !== 'string' || [...item.merchant].length > 140 || !['manual', 'apple-pay'].includes(item.source) || typeof item.voided !== 'boolean' || item.source === 'apple-pay' && item.amountCents > 0) throw new Error('Una transazione non è valida o non appartiene a un conto.');
    seen.add(item.id);
    return { id: item.id, accountId: item.accountId, amountCents: item.amountCents, occurredAt: item.occurredAt, merchant: item.merchant, source: item.source, voided: item.voided };
  }).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  const clean = { accounts: cleanAccounts, transactions: cleanTransactions };
  for (const account of cleanAccounts) if (!cents(accountBalance(clean, account.id))) throw new Error('Il saldo risultante del conto supera il limite consentito.');
  return clean;
}
function findAccount(state, accountId) {
  const account = state.accounts.find(item => item.id === accountId);
  if (!account) throw new Error('Conto non trovato.');
  return account;
}

function movementStatus(account, item) {
  if (item.accountId !== account.id) return null;
  if (item.voided) return 'voided';
  return item.occurredAt > account.openingAt ? 'included' : 'alreadyIncluded';
}

function balanceAt(account, transactions, through) {
  return account.openingCents + transactions.reduce((total, item) => (
    movementStatus(account, item) === 'included' && (!through || item.occurredAt <= through) ? total + item.amountCents : total
  ), 0);
}

export function accountBalance(state, accountId) {
  return balanceAt(findAccount(state, accountId), state.transactions);
}

export function accountBalanceDetails(state, accountId) {
  const account = findAccount(state, accountId);
  let incomeCents = 0, expenseCents = 0, includedCount = 0, alreadyIncludedCount = 0, voidedCount = 0;
  const recentMovements = [];
  // The validated ledger sorts movements oldest first.
  for (let i = state.transactions.length - 1; i >= 0; i--) {
    const item = state.transactions[i], status = movementStatus(account, item);
    if (status === 'included') {
      if (item.amountCents >= 0) incomeCents += item.amountCents;
      else expenseCents -= item.amountCents;
      includedCount++;
      if (recentMovements.length < 5) recentMovements.push(item);
    } else if (status === 'alreadyIncluded') alreadyIncludedCount++;
    else if (status === 'voided') voidedCount++;
  }
  return { account, incomeCents, expenseCents, balanceCents: account.openingCents + incomeCents - expenseCents,
    includedCount, alreadyIncludedCount, voidedCount, recentMovements };
}

/** Record the balance as it was known at the effective date of a correction. */
export function replaceCheckpoint(state, account, { openingCents, openingAt, source, recordedAt = openingAt }) {
  const next = { ...account, openingCents, openingAt };
  if (account.openingCents === openingCents && account.openingAt === openingAt) return next;
  if (openingAt < account.openingAt) {
    if (account.balanceCorrections) next.balanceCorrections = account.balanceCorrections.filter(event => event.effectiveAt <= openingAt);
    return next;
  }
  const beforeCents = balanceAt(account, state.transactions, openingAt);
  if (beforeCents !== openingCents) {
    const event = { id: crypto.randomUUID(), recordedAt, effectiveAt: openingAt, beforeCents, afterCents: openingCents, source };
    next.balanceCorrections = [...(account.balanceCorrections || []), event];
  }
  return next;
}

export const totalBalance = state => state.accounts.filter(account => !account.archived).reduce((total, account) => total + accountBalance(state, account.id), 0);
export function setAccount(state, account) {
  const previous = state.accounts.find(item => item.id === account.id);
  const revised = previous ? {
    ...replaceCheckpoint(state, previous, { openingCents: account.openingCents, openingAt: account.openingAt, source: 'manual' }),
    name: account.name, currency: account.currency, archived: account.archived
  } : account;
  const accounts = state.accounts.filter(item => item.id !== account.id).concat(revised);
  return { ...state, ...validateLedger(accounts, state.transactions) };
}
export function addTransaction(state, transaction) {
  const existing = state.transactions.find(item => item.id === transaction.id);
  if (existing) {
    if (JSON.stringify(existing) !== JSON.stringify(transaction)) throw new Error('Questo identificativo è già usato da un’altra transazione.');
    return state;
  }
  if (state.accounts.find(account => account.id === transaction.accountId)?.archived) throw new Error('Riattiva il conto prima di registrare un movimento.');
  return { ...state, ...validateLedger(state.accounts, [...state.transactions, transaction]) };
}
export function voidTransaction(state, id) {
  if (!state.transactions.some(item => item.id === id)) throw new Error('Transazione non trovata.');
  return { ...state, ...validateLedger(state.accounts, state.transactions.map(item => item.id === id ? { ...item, voided: true } : item)) };
}
