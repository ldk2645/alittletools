import test from 'node:test';
import assert from 'node:assert/strict';
import {collectOrders,nodeCodes,setNodeCodes} from '../src/collection.js';
import {copyText} from '../src/remark-engine.js';
import {defaults,tree} from '../src/group-engine.js';
import {validView} from '../src/view-preferences.js';
import {validPresets} from '../src/preset-store.js';

const row = (line,productCode,orderId,platform,subsidy='非国补') => ({
  line, productCode, orderId, platform, subsidy, platforms:[platform],
  family:platform==='拼多多'?'拼多多':'非拼多多', key:JSON.stringify([subsidy,productCode,orderId])
});
const rows = [
  row(2,'0001','0010','拼多多','国补'),
  row(3,'0001','0011','拼多多'),
  row(4,'0002','0012','京东'),
  row(5,'0001','0013','喵速达'),
  row(6,'0003','0012','京东')
];
const output = (node,view,rules=[]) => copyText(collectOrders(node,view,rules).groups);
const rule = (note,code) => ({enabled:true,remark:note,conditions:{productCodes:[code],platforms:[]}});

test('同一编码在两类订单、父节点与两个平台分支的选择与复制各自独立',()=>{
  const v=defaults(), [sub,other]=tree(rows,v).roots, [pdd,rest]=other.children;
  for(const node of [sub,other,pdd,rest])setNodeCodes(v,node,['0001']);
  assert.deepEqual([sub,other,pdd,rest].map(n=>output(n,v)),['0010','0011\n0013','0011','0013']);
  setNodeCodes(v,pdd,[]);
  assert.deepEqual(nodeCodes(v,pdd),[]);
  assert.equal(output(other,v),'0011\n0013');
  assert.equal(output(rest,v),'0013');
});

test('分支内多编码去重保留源序、前导零；零匹配只保留选项',()=>{
  const v=defaults(), rest=tree(rows,v).roots[1].children[1];
  setNodeCodes(v,rest,['0003','0001','0002','旧编码']);
  const r=collectOrders(rest,v,[]);
  assert.deepEqual(r.activeCodes,['0003','0001','0002']);
  assert.deepEqual([r.items,r.orders,copyText(r.groups)],[3,2,'0012\n0013']);
  v.global.platform=['拼多多'];
  const parent=tree(rows,v).roots[1];
  setNodeCodes(v,parent,['0002']);
  assert.deepEqual(collectOrders(parent,v,[]).activeCodes,[]);
  assert.equal(output(parent,v),'');
  assert.deepEqual(nodeCodes(v,parent),['0002']);
});

test('子节点与父级汇集同时继承全局、分类和分支筛选，折叠不影响订单',()=>{
  const v=defaults(), [sub,other]=tree(rows,v).roots, rest=other.children[1];
  v.global.platform=['拼多多','京东','喵速达'];
  v.local[other.id]={productCode:['0001','0002']};
  v.local[rest.id]={platform:['喵速达']};
  for(const n of [sub,other,rest]){setNodeCodes(v,n,['0001','0002']);v.expanded[n.id]=false;}
  const [a,b]=tree(rows,v).roots;
  assert.deepEqual([output(a,v),output(b,v),output(b.children[1],v)],['0010','0011\n0013','0013']);
});

test('切换分组保存各自选择，同名的具体平台与平台家族互不借用',()=>{
  const v=defaults(), original=tree(rows,v).roots[1], family=original.children[0];
  setNodeCodes(v,original,['0001']);setNodeCodes(v,family,['0001']);
  v.modes['非国补']='platform';v.modes['国补']='platform';
  const [sub,other]=tree(rows,v).roots, pdd=other.children[0], jd=other.children[1];
  assert.equal(output(pdd,v),'');assert.equal(output(sub.children[0],v),'');
  setNodeCodes(v,jd,['0002','0003']);assert.equal(output(jd,v),'0012');
  assert.equal(output(other,v),'0011\n0013');
  v.modes['非国补']='sku';assert.equal(output(tree(rows,v).roots[1],v),'0011\n0013');
  v.modes['非国补']='family';assert.equal(output(tree(rows,v).roots[1].children[0],v),'0011');
});

test('备注冲突仅阻止包含冲突订单的节点，重复单号相同备注合并',()=>{
  const v=defaults(), other=tree(rows,v).roots[1], [pdd,rest]=other.children;
  for(const n of [pdd,rest,other])setNodeCodes(v,n,['0001','0002','0003']);
  const different=[rule('仓甲','0002'),rule('仓乙','0003')];
  assert.match(collectOrders(rest,v,different).blocked,/0012/);
  assert.match(collectOrders(other,v,different).blocked,/0012/);
  assert.equal(collectOrders(pdd,v,different).blocked,'');
  assert.match(collectOrders(rest,v,[rule('仓甲','0002'),rule('仓乙','0002')]).blocked,/待确认/);
  const resolved=collectOrders(rest,v,[rule('仓甲','0002'),rule('仓甲','0003')]);
  assert.equal(resolved.blocked,'');assert.equal(copyText(resolved.groups),'0012\n仓甲\n\n0013');
});

test('方案与视图按节点保存；旧清单可读取但不会自动在新节点生效',()=>{
  const old=defaults();delete old.collections;
  const [sub,other]=tree(rows,old).roots;
  for (const view of [old,{...old,collection:['0001','0002']}]){
    assert.ok(validPresets([{id:'old',name:'旧方案',view}]));
    assert.deepEqual(nodeCodes(view,sub),[]);assert.deepEqual(nodeCodes(view,other),[]);
  }
  const v={...old,collection:['0001','0002']};
  setNodeCodes(v,sub,['0001']);
  const restored=JSON.parse(JSON.stringify(v));
  assert.ok(validPresets([{id:'new',name:'新方案',view:restored}]));
  assert.equal(output(sub,restored),'0010');assert.equal(output(other,restored),'');
  assert.deepEqual(restored.collection,['0001','0002']);
  for(const bad of [{'unknown':['0001']},{[sub.id]:[1]},{[sub.id]:['a','a']}]){
    assert.equal(validView({...v,collections:bad}),false);
  }
  assert.equal(validView({...old,collection:[123]}),false);
});
