import {test} from 'node:test';import assert from 'node:assert/strict';import {build,insights,shift} from '../public/model.js';const initial={from:'2026-12-10',to:'2026-12-11',products:[],dim:'spu'};
const row=(sku,q,s,profit=0)=>({name:'A',spec:sku,sku,q,s,fq:q,fs:s,returns:0,rs:0,rq:0,profit,lines:1});
const day=(n,rows,shop='甲')=>{
  const date=shift(initial.from,n);
  return {date,key:date+shop,platform:'淘宝天猫',owner:'经营者',shop,hash:JSON.stringify(rows),rows};
};
import {excludeOrder} from '../src/workbook.js';
test('订单状态、赠品和缺失付款日期过滤',()=>{
  for(const status of ['已发货','发货中','已付款待审核'])assert.equal(excludeOrder(status,'否','2026-01-01'),'');
  for(const status of ['取消','异常','待付款','未知'])assert.ok(excludeOrder(status,'否','2026-01-01'));
  assert.ok(excludeOrder('已发货','是','2026-01-01'));
  assert.ok(excludeOrder('已发货','否',''));
});
test('订单表按商品金额分析，不推算毛利和逆向销售',()=>{
  const orders=build([day(0,[row('1',1,10000,null)]),day(1,[row('1',2,20000,null)])],{...initial,orders:true});
  const result=JSON.stringify(insights(orders));
  assert.match(result,/销量影响/);
  assert.doesNotMatch(result,/退货|毛利/);
});

