import test from 'node:test';
import assert from 'node:assert/strict';
import {collectOrders} from '../src/collection.js';
import {copyText} from '../src/remark-engine.js';
import {defaults,tree} from '../src/group-engine.js';
import {validView} from '../src/view-preferences.js';
import {validPresets} from '../src/preset-store.js';

const row = (line,productCode,orderId,platform,subsidy) => ({
  line, productCode, orderId, platform, subsidy, platforms:[platform],
  family:'非拼多多', key:JSON.stringify([subsidy,productCode,orderId])
});
const rows = [
  row(2,'0002','0010','京东','非国补'),
  row(3,'0001','0011','京东','国补'),
  row(4,'0003','0011','喵速达','非国补'),
  row(5,'0001','0012','喵速达','非国补')
];
test('汇集跨编码去重，保留前导零与源顺序，独立于展开和分组',()=>{
  const v=defaults(),codes=['0001','0002','0003'];
  for(const mode of ['sku','family','platform']){
    v.modes['非国补']=mode;v.expanded={'["国补"]':false};
    const result=collectOrders(tree(rows,v).rows,codes,[]);
    assert.deepEqual([result.active,result.items,result.orders],[3,4,3]);
    assert.equal(copyText(result.groups),'0010\n0011\n0012');
  }
});
test('汇集仅使用筛选后可见订单；未匹配的编码可以留在方案中',()=>{
  const v=defaults();v.global.platform=['京东'];v.collection=['0001','0003','旧编码'];
  const result=collectOrders(tree(rows,v).rows,v.collection,[]);
  assert.deepEqual([result.active,result.items,result.orders],[1,1,1]);
  assert.equal(copyText(result.groups),'0011');
  assert.equal(collectOrders(rows,[],[]).orders,0);
});
test('有冲突的商品与跨编码不同备注阻止汇集复制，备注相同可合并',()=>{
  const codes=['0001','0003'];
  const r=(name,code)=>({enabled:true,remark:name,conditions:{productCodes:[code],platforms:[]}});
  assert.match(collectOrders(rows,codes,[r('仓甲','0001'),r('仓乙','0001')]).blocked,/待确认/);
  assert.match(collectOrders(rows,codes,[r('仓甲','0001'),r('仓乙','0003')]).blocked,/0011/);
  const result=collectOrders(rows,codes,[r('仓甲','0001'),r('仓甲','0003')]);
  assert.equal(result.blocked,'');assert.equal(copyText(result.groups),'0011\n0012\n仓甲');
});
test('新方案保存汇集编码，兼容旧方案并拒绝错误的编码类型',()=>{
  const old=defaults();delete old.collection;
  assert.ok(validPresets([{id:'old',name:'旧方案',view:old}]));
  assert.ok(validView({...old,collection:['0001','0002']}));
  assert.equal(validView({...old,collection:[123]}),false);
});
