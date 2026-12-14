import {test} from 'node:test';
import assert from 'node:assert/strict';


import {readWorkbook,calendar,InputError} from '../src/workbook.js';
import {build,rate,combine,overlap,insights,decompose,shift,amount} from '../public/model.js';

const initial={from:'2026-12-10',to:'2026-12-11',products:[],dim:'spu'};
const row=(sku,q,s,profit=0)=>({name:'A',spec:sku,sku,q,s,fq:q,fs:s,returns:0,rs:0,rq:0,profit,lines:1});
const day=(n,rows,shop='甲')=>{
  const date=shift(initial.from,n);
  return {date,key:date+shop,platform:'淘宝天猫',owner:'经营者',shop,hash:JSON.stringify(rows),rows};
};
const two=[
  day(0,[row('0001',2,220000),row('0002',1,200000)]),
  day(1,[row('0001',3,310000),{...row('0002',-1,-200000),fq:0,fs:0,returns:1,rq:-1,rs:-200000}])
];

test('日期接受 Excel 序列号和文本，拒绝不存在的日期',()=>{
  assert.equal(calendar('2026年12月10日'),initial.from);
  assert.equal(calendar('2026/12/11 08:00:00'),initial.to);
  assert.equal(calendar('20261210'),initial.from);
  assert.equal(calendar('2026-02-29'),null);
  assert.equal(calendar(45292),'2024-01-01');
  assert.equal(calendar(45292-1462,true),'2024-01-01');
  assert.equal(shift('2024-02-28',1),'2024-02-29');
});
test('SPU 合并规格，SKU 保留前导零和负数',()=>{
  const v=build(two,initial);
  assert.equal(v.rows.length,1);
  assert.equal(v.rows[0].codes.size,2);
  assert.equal(v.overall.delta.q,-1);
  assert.equal(v.overall.now.returns,1);
  assert.equal(v.overall.cum.q,5);
  assert.equal(v.overall.cum.s,530000);
  const s=build(two,{...initial,dim:'sku',products:['0002']});
  assert.equal(s.rows.length,1);
  assert.equal(s.overall.now.q,-1);
  assert.equal(s.overall.delta.s,-400000);
  assert.equal(s.overall.now.avg,null);
  assert.ok(insights(s)[1].body.includes('均价不可比'));
});
test('多店铺筛选和空营业日',()=>{
  const groups=[...two,day(0,[row('0001',20,9999)],'乙')];
  const v=build(groups,{...initial,shop:'乙'});
  assert.equal(v.canCompare,false);
  assert.equal(v.overall.cum.q,20);
  assert.equal(v.overall.now,null);
  assert.equal(v.daily.at(-1),null);
  assert.equal(build(groups,initial).variableScope,true);
});
test('单日只与上一自然日比较，未导入基期时不得生成涨跌',()=>{
  const f={...initial,from:initial.to};
  assert.equal(build(two,f).overall.delta.q,-1);
  const v=build([two[1]],f);
  assert.equal(v.canCompare,false);
  assert.equal(v.overall.delta.s,null);
  assert.equal(v.overall.now.s,110000);
  assert.equal(insights(v).length,3);
});
test('区间比较覆盖完整基期，缺一天不以 0 填补',()=>{
  const f={...initial,compare:'period'};
  const data=[...two,day(-1,[row('0003',1,1000)])];
  assert.equal(build(data,f).canCompare,false);
  data.push(day(-2,[row('0003',2,8000)]));
  const v=build(data,f);
  assert.equal(v.canCompare,true);
  assert.equal(v.overall.prev.s,9000);
  assert.equal(v.overall.delta.s,521000);
  assert.equal(v.overall.now.q,5);
  const missing=build([two[0],day(2,[row('0001',3,4)])],{...initial,to:'2026-12-12'});
  assert.deepEqual(missing.missing,['2026-12-11']);
  assert.equal(missing.daily[1],null);
  assert.equal(missing.canCompare,true);
});
test('基期非正不算涨幅，真实零与商品无记录有单独标识',()=>{
  assert.equal(rate(10,-1),null);assert.equal(rate(10,0),null);
  assert.equal(rate(5,5),0);assert.equal(rate(0,8),-1);
  const v=build([two[0],day(1,[row('0001',0,0)])],{...initial,dim:'sku'});
  assert.equal(v.rows[0].now.lines,1);assert.equal(v.rows[1].now.lines,0);
  assert.equal(v.rows[1].delta.q,-1);
});
test('同范围相同数据去重，不同数据提示冲突且能恢复原值',()=>{
  const extended=[two[0],day(1,[row('0001',1,35)]),day(2,[row('0001',1,35)])];
  const existing={groups:two};
  const o=overlap(two,extended);
  assert.equal(o.repeated.length,1);assert.equal(o.conflicts.length,1);
  assert.equal(combine([existing,{groups:extended}]).length,3);
  assert.equal(combine([existing,{groups:extended}])[1].rows[0].s,35);
  assert.equal(combine([existing])[1].rows[0].s,310000);
});
test('部门毛利缺失不以零代替，销量与均价、逆向、调整之和核对销售额差',()=>{
  const v=build([two[0],day(1,[...two[1].rows,row('0003',0,0,null),{...row('0004',0,300),fs:0}])],initial);
  assert.equal(v.overall.now.profit,null);assert.equal(v.overall.delta.profit,null);
  const d=decompose(v.overall.now,v.overall.prev);
  assert.equal(d.other,300);assert.equal(d.reverse,-200000);
  assert.ok(Math.abs(Object.values(d).reduce((a,n)=>a+n)-v.overall.delta.s)<1e-6);
});
test('错误文件与日期范围会被拒绝',async()=>{
  await assert.rejects(readWorkbook(Buffer.from('broken')),InputError);
  assert.throws(()=>build(two,{...initial,from:'2026-12-12'}),/起止日期/);
});
