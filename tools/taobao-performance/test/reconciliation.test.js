import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ledgerResult,addLedger,ledgerFields} from '../src/reconciliation.js';
test('部门核对分开列出仓配、保留正向抵扣和并列原因；不能把履约毛利加入亏损',()=>{
 const state={rows:1};
 const fields={...Object.fromEntries(Object.keys(ledgerFields).map(k=>[k,0])),logistics:300,delivery:200,warehouse:100,penalty:-200,
 afterSub:0,afterSelling:0,afterDelivery:-500,afterPromo:-500,afterLabor:-500,afterFinance:-500,afterDigital:-500,afterOther:-500,department:-500};
 addLedger(state,k=>fields[k],0,false);const ledger=ledgerResult(state,-5);
 assert.equal(ledger.complete,true);assert.equal(ledger.gap,0);assert.equal(ledger.calculated,-5);
 assert.equal(ledger.main,'非仓储物流、平台扣罚');assert.deepEqual(ledger.secondary,['仓储服务费']);
 fields.department+=50;const partial={rows:1};addLedger(partial,k=>fields[k],0,false);
 assert.equal(ledgerResult(partial,-4.50).complete,false);assert.equal(ledgerResult(partial,-4.50).main,'主因待核查');
});

test('利息调整和扣罚冲回按源符号抵销，仓储与配送不重计', () => {
  const state = {rows:2};
  const zero = Object.fromEntries(Object.keys(ledgerFields).map(k=>[k,0]));
  for(const sign of [1,-1]){
    const fields = {
      ...zero, delivery:100*sign, warehouse:50*sign, logistics:150*sign,
      penalty:-200*sign, afterDelivery:-350*sign, afterPromo:-350*sign, afterLabor:-350*sign,
      finance:75*sign, afterFinance:-425*sign, afterDigital:-425*sign,
      afterOther:-425*sign, department:-425*sign
    };
    addLedger(state,key=>fields[key],0,true);
  }
  const ledger = ledgerResult(state,0);
  assert(ledger.complete);
  assert.equal(ledger.calculated,0);
  assert(ledger.parts.every(p=>p.amount===0));
  assert.deepEqual(ledger.secondary,[]);
});
