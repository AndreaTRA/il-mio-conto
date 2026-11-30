import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../public/model.js';
import * as L from '../public/ledger.js';
import { mergeArchives } from '../public/sync-merge.js';
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const accounts=ids.map((id,i)=>({id,name:['Fineco','Attività virtuali'][i],openingCents:[200000,50000][i],openingAt:'2026-11-01T00:00:00.000Z',currency:'EUR',archived:false}));
const base=()=>M.validateState({...M.emptyState(),accounts});
const at='2026-11-13T12:00:00.000Z';
const verify=(state,values=[250000,70000],extra={})=>M.reconcileMonthly(state,{month:'2026-11',verifiedAt:at,balances:ids.map((accountId,i)=>({accountId,balanceCents:values[i]})),...extra},at);
test('monthly verification saves each correct balance and the sum, including income missing from Wallet',()=>{
 const state=verify(base());
 assert.equal(L.totalBalance(state),320000);
 assert.deepEqual(state.entries[0].accountBalances.map(a=>a.balanceCents),[250000,70000]);
 assert.equal(state.entries[0].balanceCents,320000);
 assert.equal(state.entries[0].verifiedAt,at);
 assert.deepEqual(M.balanceReminders(state,'2026-11-13'),[]);
 assert.deepEqual(M.validateState(JSON.parse(JSON.stringify(state))),state);
});
test('all balances are required, zeros and negatives are allowed and errors never mutate the original',()=>{
 const state=base(),original=JSON.stringify(state);
 assert.throws(()=>M.reconcileMonthly(state,{month:'2026-11',verifiedAt:at,balances:[{accountId:ids[0],balanceCents:1}]},at));
 assert.throws(()=>verify(state,[250000,null]));
 assert.throws(()=>verify(state,[250000,NaN]));
 assert.equal(JSON.stringify(state),original);
 assert.equal(verify(state,[0,-100]).entries[0].balanceCents,-100);
 assert.throws(()=>verify(state,[100000000000,100000000000]));
});
test('pre-verification expenses are included once; newer payments subtract from the new checkpoint',()=>{
 let state=L.addTransaction(base(),{id:crypto.randomUUID(),accountId:ids[0],amountCents:-2000,occurredAt:'2026-11-13T10:00:00.000Z',merchant:'Spesa',source:'apple-pay',voided:false});
 state=verify(state);
 assert.equal(L.accountBalance(state,ids[0]),250000);
 state=L.addTransaction(state,{id:crypto.randomUUID(),accountId:ids[0],amountCents:-1000,occurredAt:'2026-11-13T13:00:00.000Z',merchant:'Nuova spesa',source:'apple-pay',voided:false});
 assert.equal(L.accountBalance(state,ids[0]),249000);
 assert.equal(state.entries[0].balanceCents,320000);
});
test('a past verification preserves live balances and the actual as-of date survives export',()=>{
 const state=verify(base(),[100000,20000],{month:'2026-10',verifiedAt:'2026-10-13T12:00:00.000Z'});
 assert.equal(L.totalBalance(state),250000);
 assert.equal(state.entries[0].balanceCents,120000);
 assert.match(M.csvFor(state),/13\/10\/2026/);
 assert.throws(()=>verify(base(),undefined,{verifiedAt:'2026-11-14T12:00:00.000Z'}));
 assert.throws(()=>verify(base(),undefined,{month:'2026-10'}));
});
test('new accounts reopen this month’s reminder but retain legacy monthly history',()=>{
 let state=M.setEntry(base(),{month:'2026-10',balanceCents:200000,note:''});
 state=M.setEntry(state,{month:'2026-11',balanceCents:250000,note:''});
 assert.deepEqual(M.balanceReminders(state,'2026-11-13').map(r=>r.month),['2026-11']);
 state=verify(state);
 const extra={...accounts[0],id:crypto.randomUUID(),name:'Revolut',openingAt:'2026-11-13T13:00:00.000Z'};
 state=L.setAccount(state,extra);
 assert.equal(M.monthlyAccountRows(state,'2026-11').length,3);
 assert.deepEqual(M.balanceReminders(state,'2026-11-13').map(r=>r.month),['2026-11']);
 assert.equal(state.entries.find(e=>e.month==='2026-10').balanceCents,200000);
});
test('monthly snapshots reject total mismatches, wrong dates and duplicate account rows',()=>{
 const state=verify(base()),entry=state.entries[0];
 for(const bad of [{...entry,balanceCents:1},{...entry,verifiedAt:'2026-10-13T12:00:00.000Z'},{...entry,accountBalances:[entry.accountBalances[0],entry.accountBalances[0]]}]) assert.throws(()=>M.validateState({...state,entries:[bad]}));
});
test('a monthly verification merges with an arriving card payment without dropping snapshot details',()=>{
 const initial=base(),local=verify(initial),remote=L.addTransaction(initial,{id:crypto.randomUUID(),accountId:ids[0],amountCents:-500,occurredAt:'2026-11-13T13:00:00.000Z',merchant:'POS',source:'apple-pay',voided:false});
 const result=mergeArchives(initial,local,remote);
 assert.equal(result.conflicts.length,0);
 assert.equal(result.payload.entries[0].accountBalances.length,2);
 assert.equal(L.totalBalance(result.payload),319500);
});
test('conflicting monthly verifications keep their breakdown and total together',()=>{
 const initial=verify(base()),local=verify(initial,[260000,70000]),remote=verify(initial,[250000,80000]);
 const result=mergeArchives(initial,local,remote);
 assert.ok(result.conflicts.some(c=>c.path==='entries.2026-11.snapshot'));
 const selected=mergeArchives(initial,local,remote,'remote').payload;
 assert.equal(selected.entries[0].balanceCents,330000);
 assert.equal(selected.entries[0].accountBalances[1].balanceCents,80000);
});
test('the overview total and goal forecast include every active account and new card payments',()=>{
 let state=base();state.settings={targetCents:1000000,deadline:'2026-12-31'};
 state=M.setEntry(state,{month:'2026-11',balanceCents:200000,note:'Solo saldo storico'});
 let plan=M.goalPlan(state,'2026-11-13');
 assert.equal(plan.balanceCents,250000);assert.equal(plan.usesAccounts,true);assert.equal(plan.accountCount,2);
 assert.equal(plan.monthlyCents,750000);
 state=L.addTransaction(state,{id:crypto.randomUUID(),accountId:ids[0],amountCents:-500,occurredAt:'2026-11-13T13:00:00.000Z',merchant:'POS',source:'apple-pay',voided:false});
 plan=M.goalPlan(state,'2026-11-13');assert.equal(plan.balanceCents,249500);assert.equal(plan.missingCents,750500);
 state=L.setAccount(state,{...accounts[1],archived:true});
 assert.equal(M.goalPlan(state,'2026-11-13').balanceCents,199500);
 assert.equal(state.entries[0].balanceCents,200000);
});

test('the current month compares live savings to the quota set from the previous balance', () => {
 const today = '2026-11-13';
 let state = verify(base(), [150000, 50000], { month: '2026-10', verifiedAt: '2026-10-31T12:00:00.000Z' });
 state.settings = { targetCents: 320000, deadline: '2026-12-31' };
 const progress = () => M.monthlyGoalProgress(state, M.goalPlan(state, today));
 assert.equal(progress().targetCents, 60000);
 assert.equal(progress().savedCents, 50000);
 assert.equal(progress().differenceCents, -10000);
 assert.equal(progress().remainingCents, 10000);

 state = L.addTransaction(state, { id: crypto.randomUUID(), accountId: ids[0], amountCents: 25000,
  occurredAt: '2026-11-13T09:00:00.000Z', merchant: 'Entrata', source: 'manual', voided: false });
 assert.equal(progress().savedCents, 75000);
 assert.equal(progress().targetCents, 60000);
 assert.equal(progress().differenceCents, 15000);
 assert.equal(progress().remainingCents, 0);

 state = L.setAccount(state, { ...accounts[1], archived: true });
 assert.equal(progress().savedCents, 75000);
 assert.equal(progress().targetCents, 85000);
 state = L.setAccount(state, { ...accounts[1], id: crypto.randomUUID() });
 assert.equal(progress().accountsChanged, true);
 assert.equal(progress().savedCents, null);
 assert.equal(progress().remainingCents, null);
});

test('monthly progress distinguishes missing history, lost savings and a month with no quota', () => {
 const today = '2027-01-15';
 let state = { ...M.emptyState(), settings: { targetCents: 121001, deadline: '2027-02-28' } };
 const progress = () => M.monthlyGoalProgress(state, M.goalPlan(state, today));
 state = M.setEntry(state, { month: '2026-11', balanceCents: 95000, note: '' });
 assert.equal(progress().targetCents, null);
 state = M.setEntry(state, { month: '2026-12', balanceCents: 101000, note: '' });
 assert.equal(progress().previousMonth, '2026-12');
 assert.equal(progress().targetCents, 10001);
 assert.equal(progress().savedCents, null);
 state = M.setEntry(state, { month: '2027-01', balanceCents: 94000, note: '' });
 assert.equal(progress().savedCents, -7000);
 assert.equal(progress().differenceCents, -17001);
 assert.equal(progress().remainingCents, 17001);
 state.settings = { ...state.settings, targetCents: 90000 };
 assert.equal(progress().targetCents, 0);
 assert.equal(progress().progress, 0);
 state = M.setEntry(state, { month: '2027-01', balanceCents: 101000, note: '' });
 assert.equal(progress().differenceCents, 0);
 assert.equal(progress().remainingCents, 0);
 assert.equal(progress().progress, 1);
 state.settings = { ...state.settings, deadline: '2026-12-31' };
 assert.equal(progress().targetCents, null);
 assert.equal(progress().savedCents, 0);
});

test('monthly history follows account corrections and keeps the last Rome-local amount after rollover', () => {
 const november = verify(base(), [1204090, 200000]);
 const justBeforeMidnight = '2026-11-30T22:59:59.999Z';
 const adjusted = L.setAccount(november, { ...november.accounts[0], openingCents: 1198400, openingAt: justBeforeMidnight });
 const history = (state, date, month) => M.entryFor(M.historyState(state, date), month);
 assert.equal(history(adjusted, '2026-11-30', '2026-11').balanceCents, 1398400);
 assert.equal(history(adjusted, '2026-11-30', '2026-11').tracked, true);
 assert.equal(M.entryFor(adjusted, '2026-11').balanceCents, 1404090);
 assert.equal(M.entryFor(adjusted, '2026-11').verifiedAt, at);

 // The available checkpoint can repair a legacy gap even if the app is first opened in December.
 assert.equal(history(adjusted, '2026-12-01', '2026-11').balanceCents, 1398400);
 const closed = M.trackMonthlyBalance(adjusted, justBeforeMidnight);
 const justAfterMidnight = '2026-11-30T23:00:00.000Z';
 const december = M.trackMonthlyBalance(L.setAccount(closed, { ...closed.accounts[0], openingCents: 1210400, openingAt: justAfterMidnight }), justAfterMidnight);
 const firstSave = M.trackChangedMonthlyBalance(adjusted, L.setAccount(adjusted, { ...adjusted.accounts[0], openingCents: 1210400, openingAt: justAfterMidnight }), justAfterMidnight);
 assert.deepEqual(firstSave.monthlyTracking, december.monthlyTracking);
 assert.equal(history(december, '2026-12-01', '2026-11').balanceCents, 1398400);
 assert.equal(history(december, '2026-12-01', '2026-11').trackedAt, justBeforeMidnight);
 assert.equal(history(december, '2026-12-01', '2026-12').balanceCents, 1410400);
 assert.equal(M.entryFor(december, '2026-12').verifiedAt, undefined);
 assert.deepEqual(M.balanceReminders(december, '2026-12-01').map(reminder => reminder.month), ['2026-12']);
 assert.deepEqual(M.validateState(JSON.parse(JSON.stringify(december))), december);
 const csv = M.csvFor(M.historyState(december, '2026-12-01'));
 assert.match(csv, /Saldo del mese \(€\)/);
 assert.match(csv, /"30\/11\/2026";"13984,00"/);

 const goal = { ...december, settings: { targetCents: 1500000, deadline: '2026-12-31' } };
 assert.equal(M.monthlyGoalProgress(goal, M.goalPlan(goal, '2026-12-01')).savedCents, 12000);
 const changedScope = L.setAccount(goal, { ...goal.accounts[1], archived: true });
 assert.equal(M.monthlyGoalProgress(changedScope, M.goalPlan(changedScope, '2026-12-01')).accountsChanged, true);
});

test('an explicit historical correction wins over its prior automated balance without changing current checkpoints', () => {
 const november = verify(base());
 const adjusted = L.setAccount(november, { ...november.accounts[0], openingCents: 240000, openingAt: '2026-11-30T18:00:00.000Z' });
 const starting = M.trackMonthlyBalance(adjusted, '2026-11-30T18:00:00.000Z');
 const corrected = verify(starting, [245000, 70000]);
 assert.equal(L.totalBalance(corrected), 310000);
 assert.equal(M.entryFor(M.historyState(corrected, '2026-12-01'), '2026-11').balanceCents, 315000);
 assert.deepEqual(corrected.monthlyTracking, []);
 const merged = mergeArchives(starting, starting, corrected);
 assert.deepEqual(merged.conflicts, []);
 assert.equal(M.entryFor(M.historyState(merged.payload, '2026-12-01'), '2026-11').balanceCents, 315000);
});

test('old clients omitting optional history do not erase recorded closing balances', () => {
 const starting = M.trackMonthlyBalance(base(), '2026-11-30T18:00:00.000Z');
 const { monthlyTracking, ...oldClient } = starting;
 const merged = mergeArchives(starting, starting, oldClient);
 assert.deepEqual(merged.conflicts, []);
 assert.deepEqual(merged.payload.monthlyTracking, monthlyTracking);
});
