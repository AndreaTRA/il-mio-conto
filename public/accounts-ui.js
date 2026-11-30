import * as Ledger from './ledger.js';
import { entryFor, goalPlan, historyState, parseCents } from './model.js';
import { cloudConfig } from './cloud-config.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stampLabel = value => new Date(value).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
const balanceStamp = value => new Date(value).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Rome' });
const monthLabel = month => new Date(`${month}-01T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
export const balanceDetailsIcon = '<svg class="balance-details-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 9.5v4m0-7h.01"/></svg>';
export function balanceDetailsButton({ amount, label, action = 'explain-account', id, month, className = '' }) {
  return `<button type="button" class="balance-trigger ${className}" data-ledger="${action}"${id ? ` data-id="${esc(id)}"` : ''}${month ? ` data-month="${esc(month)}"` : ''} aria-label="${esc(`${label} · ${amount} · Mostra il dettaglio`)}" aria-haspopup="dialog"><strong>${esc(amount)}</strong>${balanceDetailsIcon}</button>`;
}
const decimal = value => (value / 100).toFixed(2).replace('.', ',');
const instantInput = value => {
  const date = new Date(value), local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 23);
};

export function accountsMarkup(state, money, { full = false, accountFilter = '', page = 0, movementsOnly = false, search = '', kind = 'all' } = {}) {
  const accounts = state.accounts.filter(account => full && accountFilter ? account.id === accountFilter : full || !account.archived);
  const active = state.accounts.filter(account => !account.archived);
  const query = search.trim().toLocaleLowerCase('it-IT');
  const movements = state.transactions.filter(item => (!accountFilter || item.accountId === accountFilter) && (kind === 'all' || (kind === 'expense' ? item.amountCents < 0 : item.amountCents > 0)) && (!query || [item.merchant, state.accounts.find(a => a.id === item.accountId)?.name].some(value => value?.toLocaleLowerCase('it-IT').includes(query)))).slice().reverse();
  const pages = Math.max(1, Math.ceil(movements.length / 20));
  page = Math.max(0, Math.min(page, pages - 1));
  const visible = full ? movements.slice(page * 20, page * 20 + 20) : movements.slice(0, 5);
  const markup = `<section class="panel accounts-panel" aria-labelledby="accounts-title"><div class="section-top"><div><h2 id="accounts-title">I miei conti</h2><p>Ogni spesa aggiorna solo il conto a cui appartiene.</p></div>${full ? '' : '<button class="button secondary" data-ledger="new-account">Aggiungi conto</button>'}</div>
  <div class="accounts-total"><div><p class="panel-label">Totale dei conti</p>${balanceDetailsButton({ amount: money(Ledger.totalBalance(state)), label: 'Totale dei conti', action: 'explain-total' })}</div><p>${active.length} ${active.length === 1 ? 'conto incluso' : 'conti inclusi'} · EUR<br>Saldo stimato dai movimenti registrati</p></div>
  ${accounts.length ? `<div class="account-grid">${accounts.map(account => `<article class="account-card ${account.archived ? 'archived' : ''}"><div class="account-card-title"><h3><span class="account-initial" aria-hidden="true">${esc([...account.name][0].toLocaleUpperCase('it-IT'))}</span>${esc(account.name)}</h3><span>${account.archived ? 'Escluso dal totale' : 'EUR'}</span></div>${balanceDetailsButton({ amount: money(Ledger.accountBalance(state, account.id)), label: `Saldo di ${account.name}`, id: account.id, className: 'account-value' })}<p class="account-checkpoint">Saldo verificato il ${stampLabel(account.openingAt)}</p><div class="account-card-actions"><button class="button secondary" data-ledger="edit-account" data-id="${account.id}">Gestisci</button>${account.archived ? '' : `<button class="button plain" data-ledger="wallet" data-id="${account.id}">Collega Apple Pay</button>`}</div></article>`).join('')}</div>` : `<div class="accounts-empty"><h3>Aggiungi il tuo primo conto o attività</h3><p>Inserisci il saldo esatto di Fineco, Revolut o di un’attività con un nome a tua scelta. Il totale si calcola da solo.</p></div>`}
  <p class="accounts-caption">Tocca un saldo per vedere come è calcolato. Aggiungi manualmente entrate, bonifici e spese che non arrivano da Apple Pay. Per ora i conti sono in euro.</p>${full ? '' : '<a class="button plain" href="#conti">Conti e tutti i movimenti →</a>'}</section>
  <section class="panel movements-panel" aria-labelledby="movements-title"><div class="section-top"><div><h2 id="movements-title">${full ? 'Movimenti' : 'Ultimi movimenti'}</h2><p>Spese, entrate e pagamenti Apple Pay.</p></div><button class="button secondary" data-ledger="new-movement" ${active.length ? '' : 'disabled'}>Aggiungi movimento</button></div>
  ${full ? `<div class="movement-filters"><div><label for="movement-filter">Filtra per conto</label><select id="movement-filter"><option value="">Tutti i conti</option>${state.accounts.map(account => `<option value="${account.id}" ${accountFilter === account.id ? 'selected' : ''}>${esc(account.name)}</option>`).join('')}</select></div><div><label for="movement-kind-filter">Tipo di movimento</label><select id="movement-kind-filter"><option value="all" ${kind === 'all' ? 'selected' : ''}>Entrate e uscite</option><option value="income" ${kind === 'income' ? 'selected' : ''}>Entrate</option><option value="expense" ${kind === 'expense' ? 'selected' : ''}>Uscite</option></select></div><div><label for="movement-search">Cerca un movimento</label><input id="movement-search" type="search" autocomplete="off" placeholder="Descrizione o conto" value="${esc(search)}"></div></div>` : ''}
  ${visible.length ? `<div class="movement-list">${visible.map(item => {
    const account = state.accounts.find(account => account.id === item.accountId), included = item.occurredAt > account.openingAt;
    return `<article class="movement-row ${item.voided ? 'voided' : ''}"><div><h3>${esc(item.merchant || (item.amountCents < 0 ? 'Spesa' : 'Entrata'))}</h3><p>${esc(account.name)} · ${stampLabel(item.occurredAt)}<br>${item.source === 'apple-pay' ? 'Apple Pay' : 'Manuale'}${item.voided ? ' · Annullato' : !included ? ' · Già compreso nel saldo verificato' : ''}</p></div><div class="movement-amount"><strong class="${item.amountCents < 0 ? 'negative' : 'positive'}">${item.amountCents > 0 ? '+' : ''}${money(item.amountCents)}</strong>${item.voided ? '' : `<button class="edit-button" data-ledger="void-movement" data-id="${item.id}" aria-label="Annulla movimento ${esc(item.merchant)}">Annulla</button>`}</div></article>`;
  }).join('')}</div>` : `<p class="empty-state">${accountFilter || query || kind !== 'all' ? 'Nessun movimento corrisponde ai filtri selezionati.' : 'Nessun movimento. Aggiungi una spesa o un’entrata, oppure collega Apple Pay.'}</p>`}
  ${full && pages > 1 ? `<div class="movement-pagination"><button class="button secondary" data-ledger="previous-page" ${page ? '' : 'disabled'}>Precedenti</button><span>${page + 1} / ${pages}</span><button class="button secondary" data-ledger="next-page" ${page < pages - 1 ? '' : 'disabled'}>Successivi</button></div>` : ''}</section>`;
  return movementsOnly ? markup.slice(markup.indexOf('<section class="panel movements-panel"')) : markup;
}

export function createAccountsUi({ getState, getOwner, today, numbersVisible, money, persist, render, toast, confirmAction, walletLinks, synchronize }) {
  let editing = null, editingRevision = null, walletAccount = null, secret = '', generation = 0;
  let page = 0, previousAccountFilter = null, movementAccountFilter = '', movementSearch = '', movementKind = 'all';
  const selectedAccount = () => location.hash.startsWith('#conti/') ? getState().accounts.find(account => account.id === location.hash.slice('#conti/'.length)) || null : null;
  document.body.insertAdjacentHTML('beforeend', `
  <dialog id="bank-account-dialog" aria-labelledby="bank-account-title"><form id="bank-account-form"><div class="dialog-header"><h2 id="bank-account-title">Aggiungi conto</h2><button class="icon-button" type="button" data-close aria-label="Chiudi">×</button></div><label for="bank-name">Nome del conto o attività</label><input id="bank-name" maxlength="60" placeholder="Es. Fineco, Revolut, attività virtuali" required autocomplete="off"><label for="bank-balance">Saldo esatto attuale (€)</label><input id="bank-balance" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-describedby="bank-balance-help" required><p id="bank-balance-help" class="field-help">Inserisci il saldo attuale. Le nuove spese verranno scalate da questo importo.</p><label class="ledger-check" for="bank-archived"><input id="bank-archived" type="checkbox">Escludi questo conto dal totale</label><p id="bank-error" class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" type="button" data-close>Annulla</button><button class="button primary" type="submit">Salva conto</button></div></form></dialog>
  <dialog id="movement-dialog" aria-labelledby="movement-title"><form id="movement-form"><div class="dialog-header"><h2 id="movement-title">Aggiungi movimento</h2><button class="icon-button" type="button" data-close aria-label="Chiudi">×</button></div><label for="movement-account">Conto</label><select id="movement-account" required></select><label for="movement-kind">Tipo</label><select id="movement-kind"><option value="expense">Uscita</option><option value="income">Entrata / rimborso</option></select><label for="movement-amount">Importo (€)</label><input id="movement-amount" inputmode="decimal" autocomplete="off" placeholder="0,00" required><label for="movement-merchant">Descrizione</label><input id="movement-merchant" maxlength="140" placeholder="Es. supermercato" required><label for="movement-date">Data e ora</label><input id="movement-date" type="datetime-local" step="0.001" required><p class="field-help">I movimenti precedenti al saldo verificato restano nello storico e non vengono sottratti di nuovo. Per un trasferimento fra tuoi conti registra un’uscita e un’entrata dello stesso importo.</p><p id="movement-error" class="form-error" role="alert"></p><div class="dialog-actions"><button class="button secondary" type="button" data-close>Annulla</button><button class="button primary" type="submit">Salva movimento</button></div></form></dialog>
  <dialog id="wallet-dialog" aria-labelledby="wallet-title"><div class="dialog-header"><h2 id="wallet-title">Collega Apple Pay</h2><button class="icon-button" type="button" data-close aria-label="Chiudi">×</button></div><div id="wallet-content"></div></dialog>
  <dialog id="balance-detail-dialog" aria-labelledby="balance-detail-title">
    <div class="dialog-header"><h2 id="balance-detail-title">Da dove viene il saldo?</h2><button class="icon-button" type="button" data-close aria-label="Chiudi" autofocus>×</button></div>
    <div id="balance-detail-content"></div>
  </dialog>`);
  const $ = selector => document.querySelector(selector);
  const ownerIs = owner => owner && owner === getOwner();
  function reset() { generation++; secret = ''; walletAccount = null; editing = null; previousAccountFilter = null; movementAccountFilter = ''; movementSearch = ''; movementKind = 'all'; page = 0; $('#wallet-content').replaceChildren(); $('#balance-detail-content').replaceChildren(); }
  $('#wallet-dialog').addEventListener('close', () => { generation++; secret = ''; walletAccount = null; $('#wallet-content').replaceChildren(); });
  $('#bank-account-dialog').addEventListener('close', () => { editing = null; $('#bank-account-form').reset(); });
  $('#movement-dialog').addEventListener('close', () => $('#movement-form').reset());
  $('#balance-detail-dialog').addEventListener('close', () => $('#balance-detail-content').replaceChildren());
  const amount = cents => esc(money(cents));
  const signedAmount = cents => `${cents > 0 && numbersVisible() ? '+' : ''}${amount(cents)}`;

  function balanceFormula({ openingCents, incomeCents, expenseCents, balanceCents }, title, reference = '') {
    return `<dl class="balance-formula">
      <div><dt>${title}${reference ? `<small>${esc(reference)}</small>` : ''}</dt><dd>${amount(openingCents)}</dd></div>
      <div><dt>Entrate dopo il riferimento</dt><dd>${signedAmount(incomeCents)}</dd></div>
      <div><dt>Spese dopo il riferimento</dt><dd>${amount(expenseCents ? -expenseCents : 0)}</dd></div>
      <div class="balance-formula-total"><dt>Saldo attuale</dt><dd>${amount(balanceCents)}</dd></div>
    </dl>`;
  }
  function accountExplanation({ account, incomeCents, expenseCents, balanceCents, includedCount, alreadyIncludedCount, voidedCount, recentMovements }) {
    const corrections = (account.balanceCorrections || []).slice().reverse();
    return `${balanceFormula({ openingCents: account.openingCents, incomeCents, expenseCents, balanceCents }, 'Saldo di partenza', balanceStamp(account.openingAt))}
      <p class="balance-detail-note">Già compresi nel saldo di partenza: ${alreadyIncludedCount} · Annullati: ${voidedCount}</p>
      ${recentMovements.length ? `<section class="balance-detail-section"><h3>${includedCount > recentMovements.length ? 'Ultimi movimenti conteggiati' : 'Movimenti conteggiati'}</h3>
        <ul class="balance-detail-list">${recentMovements.map(item => `<li><div><strong>${esc(item.merchant || (item.amountCents > 0 ? 'Entrata' : 'Spesa'))}</strong><small>${balanceStamp(item.occurredAt)}</small></div><b>${signedAmount(item.amountCents)}</b></li>`).join('')}</ul></section>` : ''}
      <section class="balance-detail-section"><h3>Correzioni di saldo</h3>
        ${corrections.length ? `<p class="balance-detail-note">Il saldo di partenza comprende le correzioni fino alla data indicata.</p>
        <ul class="balance-detail-list">${corrections.map(item => `<li><div><strong>${item.source === 'monthly' ? 'Verifica mensile' : 'Modifica manuale'}</strong><small>${balanceStamp(item.recordedAt)}${item.effectiveAt === item.recordedAt ? '' : ` · Saldo al ${balanceStamp(item.effectiveAt)}`}</small><small>${amount(item.beforeCents)} → ${amount(item.afterCents)}</small></div><b>${signedAmount(item.afterCents - item.beforeCents)}</b></li>`).join('')}</ul>` : '<p class="balance-detail-note">Qui vedrai le correzioni salvate da questa versione in poi.</p>'}
      </section>
      <a class="text-link balance-detail-link" href="#conti/${esc(account.id)}" data-close>Apri conti e movimenti →</a>`;
  }
  function totalExplanation(state) {
    const details = state.accounts.filter(account => !account.archived).map(account => Ledger.accountBalanceDetails(state, account.id));
    if (!details.length) return '<p class="balance-detail-note">Nessun conto è incluso nel totale.</p>';
    const totals = { openingCents: 0, incomeCents: 0, expenseCents: 0, balanceCents: 0 };
    for (const item of details) {
      totals.openingCents += item.account.openingCents;
      totals.incomeCents += item.incomeCents;
      totals.expenseCents += item.expenseCents;
      totals.balanceCents += item.balanceCents;
    }
    const excluded = state.accounts.length - details.length;
    return `${balanceFormula(totals, 'Saldi di partenza dei conti inclusi')}
      ${excluded ? `<p class="balance-detail-note">Conti esclusi dal totale: ${excluded}.</p>` : ''}
      <section class="balance-detail-section"><h3>Conto per conto</h3>${details.map(item => `<details class="balance-detail-account"><summary><span>${esc(item.account.name)}</span><strong>${amount(item.balanceCents)}</strong></summary>${accountExplanation(item)}</details>`).join('')}</section>`;
  }
  function monthExplanation(state, month, date, verifiedOnly = false) {
    const original = entryFor(state, month);
    const entry = verifiedOnly ? original : entryFor(historyState(state, date), month);
    if (entry.balanceCents === null) return '<p class="balance-detail-note">Nessun saldo disponibile per questo mese.</p>';
    const live = month === date.slice(0, 7) && state.accounts.some(account => !account.archived) && Ledger.totalBalance(state) === entry.balanceCents;
    const stamp = entry.trackedAt || entry.verifiedAt;
    const label = live ? 'Saldo aggiornato del mese' : entry.tracked ? 'Ultimo saldo del mese' : entry.verifiedAt ? 'Saldo verificato' : 'Saldo registrato';
    const canShowAccounts = original.balanceCents === entry.balanceCents && original.accountBalances;
    return `<div class="balance-detail-reading"><span>${label}${stamp ? `<small>${balanceStamp(stamp)}</small>` : ''}</span><strong>${amount(entry.balanceCents)}</strong></div>
      ${original.balanceCents !== null && original.balanceCents !== entry.balanceCents ? `<p class="balance-detail-note">Ultima verifica del mese: ${amount(original.balanceCents)} · Differenza: ${signedAmount(entry.balanceCents - original.balanceCents)}</p>` : ''}
      ${live ? totalExplanation(state) : canShowAccounts ? `<ul class="balance-detail-list">${original.accountBalances.map(row => `<li><strong>${esc(row.name)}</strong><b>${amount(row.balanceCents)}</b></li>`).join('')}</ul>` : '<p class="balance-detail-note">Per questo mese è disponibile il saldo complessivo.</p>'}`;
  }
  function openBalanceExplanation(action, id, month) {
    const state = getState();
    let subject = action === 'explain-total' ? 'Totale dei conti' : 'Patrimonio totale';
    let markup;
    if (action === 'explain-account') {
      const details = Ledger.accountBalanceDetails(state, id);
      subject = details.account.name;
      markup = `${details.account.archived ? '<p class="balance-detail-note">Conto escluso dal patrimonio totale.</p>' : ''}${accountExplanation(details)}`;
    } else if (action === 'explain-month') {
      subject = monthLabel(month);
      markup = monthExplanation(state, month, today());
    } else if (action === 'explain-portfolio' && !state.accounts.some(account => !account.archived)) {
      const entry = goalPlan(state, today()).last;
      subject = 'Ultimo saldo verificato';
      markup = entry ? monthExplanation(state, entry.month, today(), true) : '<p class="balance-detail-note">Aggiungi un conto o registra un saldo mensile per vedere il dettaglio.</p>';
    } else {
      markup = totalExplanation(state);
    }
    $('#balance-detail-content').innerHTML = `<p class="balance-detail-subject">${esc(subject)}</p>${markup}`;
    $('#balance-detail-dialog').showModal();
  }
  function openAccount(id = null) {
    editing = id ? getState().accounts.find(account => account.id === id) : null;
    editingRevision = getState().revision;
    $('#bank-account-form').reset(); $('#bank-error').textContent = '';
    $('#bank-account-title').textContent = editing ? `Gestisci ${editing.name}` : 'Aggiungi conto';
    $('#bank-name').value = editing?.name || '';
    $('#bank-balance').value = editing ? decimal(Ledger.accountBalance(getState(), id)) : '';
    $('#bank-archived').closest('label').hidden = !editing;
    $('#bank-archived').checked = editing?.archived || false;
    $('#bank-balance-help').textContent = editing ? 'Modifica direttamente il saldo. Salvando un nuovo importo, i movimenti precedenti restano nello storico e sono già compresi nel saldo.' : 'Inserisci il saldo attuale. Le nuove spese verranno scalate da questo importo.';
    $('#bank-account-dialog').showModal(); $('#bank-name').focus();
  }
  $('#bank-account-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.submitter; button.disabled = true;
    try {
      if (getState().revision !== editingRevision) throw new Error('I dati sono cambiati. Chiudi e riapri il conto prima di salvare.');
      const balanceCents = parseCents($('#bank-balance').value);
      const reconcile = !editing || balanceCents !== Ledger.accountBalance(getState(), editing.id);
      const account = { id: editing?.id || crypto.randomUUID(), name: $('#bank-name').value.trim(), openingCents: reconcile ? balanceCents : editing.openingCents, openingAt: reconcile ? new Date().toISOString() : editing.openingAt, currency: 'EUR', archived: $('#bank-archived').checked };
      await persist(Ledger.setAccount(getState(), account)); $('#bank-account-dialog').close(); toast('Conto salvato. Il totale è aggiornato.');
    } catch (error) { $('#bank-error').textContent = error.message; } finally { button.disabled = false; }
  });
  $('#movement-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.submitter; button.disabled = true;
    try {
      const amount = parseCents($('#movement-amount').value), date = new Date($('#movement-date').value);
      if (amount <= 0) throw new Error('Inserisci un importo positivo e scegli Entrata o Uscita.');
      if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now()) throw new Error('Scegli una data e un’ora valide, non future.');
      const item = { id: crypto.randomUUID(), accountId: $('#movement-account').value, amountCents: ($('#movement-kind').value === 'expense' ? -1 : 1) * amount, occurredAt: date.toISOString(), merchant: $('#movement-merchant').value.trim(), source: 'manual', voided: false };
      await persist(Ledger.addTransaction(getState(), item)); $('#movement-dialog').close(); toast('Movimento salvato sul conto selezionato.');
    } catch (error) { $('#movement-error').textContent = error.message; } finally { button.disabled = false; }
  });
  function walletMarkup(active) {
    const account = getState().accounts.find(item => item.id === walletAccount);
    if (!account) return '';
    return `<p>Conto: <strong>${esc(account.name)}</strong>. In Comandi Rapidi seleziona soltanto la carta di questo conto.</p><p class="wallet-status">${active ? 'Codice di collegamento attivo. L’automazione va configurata sul tuo iPhone.' : 'Collegamento da configurare sul tuo iPhone.'}</p>
    <ol class="wallet-steps"><li><strong>Crea il codice per questo conto.</strong><p>Consente solo di inviare spese a ${esc(account.name)}. Viene mostrato una volta; puoi revocarlo qui.</p><button class="button primary" data-ledger="create-code">${active ? 'Genera nuovo codice' : 'Genera codice'}</button>${active ? ' <button class="button secondary" data-ledger="revoke-code">Revoca codice</button>' : ''}${secret ? `<label for="wallet-secret">Codice da copiare in Comandi Rapidi</label><input id="wallet-secret" type="password" readonly autocomplete="off" value="${esc(secret)}"><button class="button secondary" data-ledger="copy-code">Copia codice</button><p class="field-help">Un nuovo codice disattiva il precedente. Chiudendo questa finestra non potrai rivederlo.</p>` : ''}</li>
    <li><strong>Crea l’automazione.</strong><p>Su iPhone apri Comandi Rapidi → Automazione → + → Transazione / Wallet. Seleziona solo la carta di ${esc(account.name)}, tutte le categorie ed “Esegui immediatamente”. Crea un’automazione vuota. Mantieni una sola automazione per questa carta, per evitare doppie registrazioni.</p></li>
    <li><strong>Prepara i dati del pagamento.</strong><p>Dall’input dell’automazione usa Importo ed Esercente. Usa una condizione “Se” per inviare solo importi con valuta EUR; se la valuta non è disponibile nell’input, chiedi conferma dell’importo in euro prima dell’invio. Formatta l’importo con 2 decimali e senza separatore delle migliaia. Aggiungi “Data attuale” e “Formatta data” in formato ISO 8601. Aggiungi “Numero casuale” da 0 a 1000000000 e un Testo con data formattata, un trattino e numero casuale: sarà l’identificativo del pagamento.</p></li>
    <li><strong>Invia a Flowly.</strong><p>Aggiungi “Ottieni contenuti dell’URL”, scegli POST, corpo JSON e inserisci i campi qui sotto. Conserva lo stesso identificativo, la stessa data e gli stessi dati se ritenti un invio fallito.</p>
    <label for="wallet-endpoint">URL</label><input id="wallet-endpoint" readonly value="${esc(cloudConfig.url + '/rest/v1/rpc/conto_wallet_ingest')}"><button class="button secondary" data-ledger="copy-url">Copia URL</button>
    <label for="wallet-apikey">Intestazione apikey</label><input id="wallet-apikey" readonly value="${esc(cloudConfig.publishableKey)}"><p class="field-help">Aggiungi anche Content-Type: application/json. Questa apikey è pubblica: il codice del conto autorizza l’invio.</p>
    <div class="table-scroll"><table class="wallet-fields"><thead><tr><th>Campo JSON (Testo)</th><th>Valore</th></tr></thead><tbody><tr><td>p_token</td><td>Il codice generato per ${esc(account.name)}</td></tr><tr><td>p_event_id</td><td>Testo data-numero casuale</td></tr><tr><td>p_amount</td><td>Importo senza separatore delle migliaia, es. 12,50</td></tr><tr><td>p_merchant</td><td>Esercente dell’input</td></tr><tr><td>p_currency</td><td>Valuta dell’importo: deve essere EUR. Se manca, chiedi conferma prima di inviare.</td></tr><tr><td>p_occurred_at</td><td>Data attuale formattata ISO 8601</td></tr></tbody></table></div><button class="button secondary" data-ledger="copy-template" ${secret ? '' : 'disabled'}>Copia modello JSON</button></li>
    <li><strong>Controlla il primo pagamento.</strong><p>La risposta deve contenere status “ok” oppure “duplicate”. Configura una notifica in Comandi Rapidi per gli errori di invio. Fai un piccolo acquisto in euro e verifica importo e conto in Flowly. Il ricevimento funziona anche con Flowly chiusa e con il Mac spento; Comandi Rapidi deve avere internet.</p></li></ol>
    <p class="accounts-caption">Questa automazione registra i nuovi pagamenti compatibili al POS. Non importa lo storico, bonifici o spese con carta fisica. Il funzionamento dipende da iOS e dalla carta e va verificato sul tuo telefono. I pagamenti in altre valute vanno registrati manualmente in euro. Non cancellare la stessa spesa su Wallet: qui viene soltanto registrata.</p><p id="wallet-error" class="form-error" role="alert"></p>`;
  }
  async function showWallet(id) {
    walletAccount = id; secret = ''; const run = ++generation, owner = getOwner();
    $('#wallet-content').innerHTML = '<p>Controllo il collegamento…</p>'; $('#wallet-dialog').showModal();
    try {
      const result = await walletLinks('list');
      if (run === generation && ownerIs(owner)) $('#wallet-content').innerHTML = walletMarkup(result.links.some(link => link.accountId === id));
    } catch (error) { if (run === generation && ownerIs(owner)) $('#wallet-content').innerHTML = `<p class="form-error">${esc(error.message)}</p><p>Connettiti a internet e sincronizza il conto prima di collegare Apple Pay.</p>`; }
  }
  document.addEventListener('input', event => {
    if (event.target.id !== 'movement-search') return;
    const position = event.target.selectionStart;
    movementSearch = event.target.value; page = 0; render();
    const field = document.querySelector('#movement-search');
    field?.focus({ preventScroll: true }); field?.setSelectionRange(position, position);
  });
  document.addEventListener('change', event => { if (event.target.id === 'movement-kind-filter') { movementKind = event.target.value; page = 0; render(); } });
  document.addEventListener('change', event => { if (event.target.id === 'movement-filter') { page = 0; if (location.hash === '#movimenti') { movementAccountFilter = event.target.value; render(); return; } location.hash = event.target.value ? 'conti/' + event.target.value : 'conti'; } });
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-ledger]'); if (!button || !getOwner()) return;
    const action = button.dataset.ledger, id = button.dataset.id;
    try {
      if (['explain-account', 'explain-total', 'explain-portfolio', 'explain-month'].includes(action)) {
        openBalanceExplanation(action, id, button.dataset.month);
        return;
      }
      if (action === 'new-account' || action === 'edit-account') openAccount(id);
      if (action === 'new-movement') {
        const active = getState().accounts.filter(account => !account.archived);
        if (!active.length) throw new Error('Aggiungi prima un conto.');
        $('#movement-form').reset(); $('#movement-error').textContent = '';
        $('#movement-account').innerHTML = active.map(account => `<option value="${account.id}">${esc(account.name)}</option>`).join('');
        const selected = selectedAccount();
        if (selected && !selected.archived) $('#movement-account').value = selected.id;
        $('#movement-date').value = instantInput(new Date().toISOString());
        $('#movement-dialog').showModal(); $('#movement-amount').focus();
      }
      if (action === 'void-movement') {
        const item = getState().transactions.find(item => item.id === id);
        if (item && await confirmAction('Annullare questo movimento?', `${item.merchant} · ${money(item.amountCents)}. Resterà nello storico come annullato e non influirà sul saldo.`, 'Annulla movimento')) { await persist(Ledger.voidTransaction(getState(), id)); toast('Movimento annullato.'); }
      }
      if (action === 'previous-page' || action === 'next-page') { page = Math.max(0, page + (action === 'next-page' ? 1 : -1)); render(); }
      if (action === 'wallet') await showWallet(id);
      if (action === 'create-code' || action === 'revoke-code') {
        const owner = getOwner(), accountId = walletAccount, run = generation;
        if (!accountId) return;
        if (!await confirmAction(action === 'create-code' ? 'Generare un codice per questo conto?' : 'Revocare il collegamento?', action === 'create-code' ? 'Il codice precedente sarà disattivato. Inserisci il nuovo codice nell’automazione della carta corretta.' : 'Le spese inviate con questo codice non saranno più accettate.', action === 'create-code' ? 'Genera codice' : 'Revoca')) return;
        button.disabled = true;
        if (action === 'create-code') { await synchronize(); if (run !== generation || !ownerIs(owner)) return; }
        const result = await walletLinks(action === 'create-code' ? 'create' : 'revoke', accountId);
        if (run !== generation || !ownerIs(owner)) return;
        secret = result.token || ''; $('#wallet-content').innerHTML = walletMarkup(result.links.some(link => link.accountId === accountId));
        ($('#wallet-secret') || $('#wallet-dialog').querySelector('button')).focus();
        toast(action === 'create-code' ? 'Codice generato. Configura ora Comandi Rapidi.' : 'Codice revocato.');
      }
      if (['copy-code', 'copy-url', 'copy-template'].includes(action)) {
        if (!navigator.clipboard?.writeText) throw new Error('La copia non è disponibile. Tieni premuto il campo e copia il testo.');
        const value = action === 'copy-code' ? secret : action === 'copy-url' ? cloudConfig.url + '/rest/v1/rpc/conto_wallet_ingest' : JSON.stringify({ p_token: secret, p_event_id: 'SOSTITUISCI_CON_DATA_E_NUMERO_CASUALE', p_amount: 'SOSTITUISCI_CON_IMPORTO', p_merchant: 'SOSTITUISCI_CON_ESERCENTE', p_currency: 'SOSTITUISCI_CON_VALUTA_VERIFICATA_EUR', p_occurred_at: 'SOSTITUISCI_CON_DATA_ISO_8601' }, null, 2);
        await navigator.clipboard.writeText(value); toast('Copiato.');
      }
    } catch (error) { if ($('#wallet-dialog').open && $('#wallet-error')) $('#wallet-error').textContent = error.message; else toast(error.message, true); }
    finally { if (button.isConnected) button.disabled = false; }
  });
  return {
    reset, selectedAccount,
    sidebarMarkup: () => getState().accounts.length ? getState().accounts.map(account => `<li><a href="#conti/${account.id}" class="sidebar-account-link ${selectedAccount()?.id === account.id ? 'active' : ''}" ${selectedAccount()?.id === account.id ? 'aria-current="page"' : ''} title="${esc(account.name)}"><span class="sidebar-account-initial" aria-hidden="true">${esc([...account.name][0].toLocaleUpperCase('it-IT'))}</span><span class="sidebar-account-name">${esc(account.name)}${account.archived ? '<small>Escluso dal totale</small>' : ''}</span></a></li>`).join('') : '<li class="sidebar-accounts-empty">Aggiungi il tuo primo conto o attività.</li>',
    markup: (full, movementsOnly = false) => {
      const accountFilter = movementsOnly ? movementAccountFilter : full ? selectedAccount()?.id || '' : '';
      if (accountFilter !== previousAccountFilter) { page = 0; previousAccountFilter = accountFilter; }
      return accountsMarkup(getState(), money, { full, accountFilter, page, movementsOnly, search: full ? movementSearch : '', kind: full ? movementKind : 'all' });
    }
  };
}
