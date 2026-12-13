// Exact leaf or subtotal headers from the audited four-row performance export.
// Subtotals and their children must never appear together in the bridge.
export const ledgerFields={
 subsidy:'平台补贴(元)',platformFee:'平台费用(元)',technology:'醒市科技服务费(元)',delivery:'配送服务费',
 afterSale:'售后成本',promotion:'推广成本',labor1:'一级人力成本',labor2:'二级人力成本',labor4:'四级人力成本',
 customer:'客服成本',otherLabor:'其他人工成本',hr:'HRBP成本',finance:'资金成本',tax:'企业扣税',
 afterSub:'加补贴余额',afterSelling:'减销售费用余额(元)',afterDelivery:'减履约费用余额(元)',afterPromo:'减推广费用余额(元)',
 afterLabor:'减人工费用余额(元)',afterFinance:'减财务费用余额(元)',afterDigital:'减数字化费用余额(元)',afterOther:'减其他费用余额(元)'
};
const labels={trade:'进销差额',subsidy:'平台补贴',platformFee:'平台费用',technology:'科技服务费',delivery:'非仓储物流',warehouse:'仓储服务费',afterSale:'售后成本',penalty:'平台扣罚',promotion:'推广成本',labor:'人工费用',interest:'利息调整',finance:'其他资金成本',tax:'企业扣税'};
export function addLedger(state,read,trade,isInterest){
 const v=Object.fromEntries(Object.keys(ledgerFields).map(k=>[k,read(k)]));
 for(const k of ['warehouse','logistics','penalty','department'])v[k]=read(k);
 const components=state.components??=new Map();
 function part(key,value){if(value===null)return;const prev=components.get(key)||{sum:0,rows:0};prev.sum+=value;prev.rows++;components.set(key,prev)}
 const minus=n=>n===null?null:-n;
 const wages=['labor1','labor2','labor4','customer','otherLabor','hr'].map(k=>v[k]);
 const labor=wages.includes(null)?null:wages.reduce((a,b)=>a+b,0);
 const equal=(target,terms)=>target!==null&&!terms.includes(null)&&Math.abs(target-terms.reduce((a,b)=>a+b,0))<=1;
 const logisticsOK=equal(v.logistics,[v.delivery,v.warehouse]);
 const checks=[
  equal(v.afterSub,[trade,v.subsidy]),equal(v.afterSelling,[v.afterSub]),logisticsOK,
  equal(v.afterDelivery,[v.afterSelling,minus(v.platformFee),minus(v.technology),minus(v.logistics),minus(v.afterSale),v.penalty]),
  equal(v.afterPromo,[v.afterDelivery,minus(v.promotion)]),equal(v.afterLabor,[v.afterPromo,minus(labor)]),
  equal(v.afterFinance,[v.afterLabor,minus(v.finance)]),equal(v.afterDigital,[v.afterFinance]),
  equal(v.afterOther,[v.afterDigital]),equal(v.department,[v.afterOther,minus(v.tax)])
 ];
 const stageNames=['加补贴余额','减销售费用余额','仓配拆分','减履约费用余额','减推广费用余额','减人工费用余额','减财务费用余额','减数字化费用余额','减其他费用余额','部门毛利'];
 const missing=state.missing??=new Set(),failed=state.failed??=new Set();
 const base={warehouse:'仓储服务费',logistics:'物流费用(元)',penalty:'平台扣罚',department:'部门毛利'};
 for(const [k,n] of Object.entries(v))if(n==null)missing.add(ledgerFields[k]||base[k]);
 if(trade===null)failed.add('销售额、商品成本和进销毛利核对');
 checks.forEach((ok,i)=>{if(!ok)failed.add(stageNames[i])});
 state.ledgerComplete=(state.ledgerComplete??true)&&checks.every(Boolean);
 part('trade',trade);
 if(!checks.every(Boolean))return;
 part('subsidy',v.subsidy);part('delivery',-v.delivery);part('warehouse',-v.warehouse);part('labor',-labor);
 for(const k of ['platformFee','technology','afterSale','promotion','tax'])part(k,-v[k]);
 part('interest',isInterest?-v.finance:0);part('finance',isInterest?0:-v.finance);part('penalty',v.penalty);
}
export function ledgerResult(state,department){
 const parts=[...(state.components||[])].filter(([,p])=>p.rows===state.rows).map(([key,p])=>({key,label:labels[key],amount:p.sum/100}));
 const calculated=parts.length?parts.reduce((s,p)=>s+Math.round(p.amount*100),0):null;
 const gap=calculated===null?null:(Math.round(department*100)-calculated)/100;
 const complete=state.ledgerComplete===true&&gap!==null&&Math.abs(gap)<=0.01;
 const negative=complete?parts.filter(p=>p.amount<0).sort((a,b)=>a.amount-b.amount):[];
 const main=negative.filter(p=>p.amount===negative[0]?.amount).map(p=>p.label);
 return {parts,complete,missing:[...(state.missing||[])],failed:[...(state.failed||[])],combined:complete&&department<=-0.5&&negative.length>=2,calculated:calculated===null?null:calculated/100,gap,
 main:complete&&department<=-0.5&&main.length?main.join('、'):'主因待核查',
 secondary:complete&&department<=-0.5?negative.filter(p=>!main.includes(p.label)).map(p=>p.label):[]};
}
