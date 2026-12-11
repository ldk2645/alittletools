import {addLedger,ledgerResult} from './reconciliation.js';
import {addOrder,finishOrders,originalId} from './order-trace.js';

export const lossRules = {
  trade:{label:'进销亏损',fields:['销售额(元)','商品成本','进销毛利(元)'],basis:'进销差额',status:'confirmed'},
  logistics:{label:'物流费用',fields:['物流费用(元)'],status:'clue'},
  warehouse:{label:'仓储服务费（含于物流）',fields:['仓储服务费'],status:'clue'},
  penalty:{label:'平台扣罚',fields:['平台扣罚'],status:'clue'},
  interest:{label:'资金利息调整',fields:['订单标识','原始订单号','ERP订单号'],status:'clue'},
  reverse:{label:'退货关联',fields:['订单标识'],status:'clue'}
};
export const cents=n=>Math.round((Math.abs(n)+Number.EPSILON)*100)*Math.sign(n);
export function optionalCents(cell) {
  const value=cell?.text?.trim();
  if(!value||!/^[-+]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value))return null;
  const n=cents(Number(value.replaceAll(',','')));
  return Number.isSafeInteger(n)?n:null;
}
export const newAnalysis=()=>({rows:0,covered:0,cost:0,revenue:0,orders:new Map(),issues:{},tags:new Set()});
export function recordAnalysis(state,row,c,n,type) {
  const cell=i=>i?row.getCell(i):null;
  const cost=optionalCents(cell(c.cost)),revenue=optionalCents(cell(c.sales)),gross=optionalCents(cell(c.gross));
  const allowed=type==='正向订单'&&cost>=0&&n.units>0||type==='逆向订单'&&cost<=0&&n.units<0||type==='调整列'&&cost===0&&revenue===0;
  const valid=allowed&&cost!==null&&revenue!==null&&gross!==null&&Math.abs(revenue-cost-gross)<=1;
  const trade=valid?revenue-cost:null;
  state.rows++;
  if(valid){state.covered++;state.cost+=cost;state.revenue+=revenue}
  if(type==='逆向订单')state.tags.add('reverse');
  if(n.penalty<0)state.tags.add('penalty');
  if(type==='调整列'&&[c.originalOrder,c.erpOrder].some(i=>i&&cell(i).text.includes('资金利息')))state.tags.add('interest');
  if(n.logistics>0)state.tags.add('logistics');
  if(n.warehouse>0)state.tags.add('warehouse');
  const interest=type==='调整列'&&[c.originalOrder,c.erpOrder].some(i=>i&&cell(i).text.includes('资金利息'));
  addLedger(state,k=>optionalCents(cell(c[k])),trade,interest);
  addOrder(state,originalId(cell(c.originalOrder)),row.number,{type,trade,fulfillment:optionalCents(cell(c.fulfillment)),department:optionalCents(cell(c.department))});
}
export function finishAnalysis(state,amounts){
  const complete=state.covered===state.rows,trade=complete?(state.revenue-state.cost)/100:null;
  const confirmed=trade!==null&&trade<0?['进销亏损']:[];
  const clues=[...state.tags].map(id=>lossRules[id].label);
  const ledger=ledgerResult(state,amounts.department);
  const difference=p=>trade===null?null:(cents(p)-cents(trade))/100;
  return {covered:state.covered,rows:state.rows,comparableSales:state.covered?state.revenue/100:null,
    comparableCost:state.covered?state.cost/100:null,trade,confirmed,clues,main:ledger.main,secondary:ledger.secondary,departmentLedger:ledger,
    status:ledger.complete?'部门调节已核对，履约待调节':complete?'进销已核对，最终毛利待调节':'成本覆盖不足',basis:'进销差额',
    fulfillmentGap:difference(amounts.fulfillment),departmentGap:ledger.gap,
    issues:state.issues,orders:finishOrders(state)};
}
