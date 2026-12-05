import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {openWorkbook,describe,mappedRows} from '../src/workbooks.js';
import {classify} from '../src/order-classifier.js';
import {tree,defaults} from '../src/group-engine.js';
import {filterRows} from '../src/filter-engine.js';
import {copyText,remarkGroups,matches} from '../src/remark-engine.js';
import {validRules} from '../src/remark-store.js';
import {validView} from '../src/view-preferences.js';
import {validPresets} from '../src/preset-store.js';
import {store} from '../src/json-store.js';
const bytes=await readFile(new URL('../samples/synthetic-orders.xlsx',import.meta.url));
const wb=await openWorkbook(bytes),sheet=wb.worksheets[0],info=describe(sheet);
const aliases=JSON.parse(await readFile(new URL('../config/platform-aliases.json',import.meta.url)));
const input=mappedRows(sheet,1,info.mapping), data=classify(input,aliases), rows=data.orders;
const id=(...parts)=>JSON.stringify(parts);
const rule=(id,remark,productCodes=[],platforms=[])=>({id,name:id,remark,enabled:true,conditions:{productCodes,platforms}});
test('原始、有效、去重计数与模拟 Excel 一致，文本号完整',()=>{
 assert.equal(data.raw,10);assert.equal(data.lockedRows,1);assert.equal(data.valid,9);assert.equal(data.duplicates,1);assert.equal(rows.length,8);
 assert.equal(rows[0].orderId,'000000000000000001');assert.equal(rows[0].productCode,'0001');
 assert.equal(rows.filter(r=>r.orderId.endsWith('004')).length,2);
 assert.equal(rows.filter(r=>r.subsidy==='国补').length,3);assert.equal(rows.filter(r=>r.family==='拼多多').length,1);
 assert.ok(data.warnings.some(x=>x.includes('歧义')));assert.ok(data.warnings.some(x=>x.includes('为空')));assert.ok(data.warnings.some(x=>x.includes('多个名称')));
});
test('空表头映射、损坏文件、格式化数字、失真长号',async()=>{
 const second=wb.worksheets[1];assert.throws(()=>mappedRows(second,2,describe(second).mapping));
 assert.equal(mappedRows(second,2,info.mapping).rows[0].orderId,'00123');
 await assert.rejects(openWorkbook(Buffer.from('invalid')));
 const s=new ExcelJS.Workbook().addWorksheet('test');s.addRows([info.names,['',12,'产品',123,'京东'],['','2','产品',1234567890123456,'京东']]);s.getCell('B2').numFmt='0000';const r=mappedRows(s,1,info.mapping);assert.equal(r.rows[0].productCode,'0012');assert.equal(r.rows.length,1);assert.match(r.warnings[0],/失真/);
});
test('重复订单平台或国补类别发生冲突时提示',()=>{
 const a=input.rows[0],d=classify({raw:3,warnings:[],rows:[a,{...a,platform:'拼多多'},{...a,tags:''}]},aliases);
 assert.equal(d.orders.length,2);assert.deepEqual(d.orders[0].platforms,['京东','拼多多']);assert.ok(d.warnings.some(x=>x.includes('冲突')));
});
test('单平台全局筛选同时作用于两个根节点，多字段 AND、字段内 OR',()=>{
 const v=defaults();v.global.platform=['喵速达'];const m=tree(rows,v);
 assert.deepEqual(m.roots.map(n=>n.rows.length),[1,2]);assert.ok(m.rows.every(r=>r.platform==='喵速达'));
 assert.deepEqual(filterRows(rows,{platform:['京东','喵速达'],productCode:['0002'],tags:'',orderId:'00000'}).map(r=>r.orderId.slice(-1)),['4','5']);
});
test('非拼多多分支继承父级，仅复制本分支可见订单',()=>{
 const v=defaults();v.global={platform:['京东','喵速达']};v.local[id('非国补')]={productCode:['0002','0003']};v.local[id('非国补','family','非拼多多')]={platform:['喵速达']};
 const m=tree(rows,v);assert.equal(m.roots[0].rows.length,2);assert.equal(m.roots[1].rows.length,1);
 const branch=m.roots[1].children[0];assert.equal(branch.source.length,3);assert.equal(copyText(remarkGroups(branch.rows,[])),rows.find(r=>r.orderId.endsWith('005')).orderId);
});
test('两类自由分组保持订单集合，折叠不改变计数或复制',()=>{
 const v=defaults();v.global={platform:['京东','喵速达']};
 for(const mode of ['platform','sku','family']){v.modes={'国补':mode,'非国补':mode};v.expanded[id('国补')]=false;
 const m=tree(rows,v);assert.deepEqual(m.rows.map(r=>r.key).sort(),filterRows(rows,v.global).map(r=>r.key).sort());if(mode==='platform')assert.equal(m.roots[0].children.length,2);}
});
test('空选项与失效值显式提示，清除后恢复原数据',()=>{
 const original=structuredClone(rows),v=defaults();v.global.platform=[];assert.equal(tree(rows,v).rows.length,0);
 v.global.platform=['不存在'];assert.ok(tree(rows,v).warnings[0].includes('不存在'));assert.equal(tree(rows,defaults()).rows.length,8);assert.deepEqual(rows,original);
});
test('商品、平台、组合以及未命中规则逐单计算，复制严格换行',()=>{
 const a=rule('A','广州',[],['喵速达']), b=rule('B','西安',['0001','0002']), c=rule('C','深圳',['0002'],['京东']);
 assert.equal(matches(c,rows[3]),true);assert.equal(matches(c,rows[4]),false);assert.equal(matches(b,rows[0]),true);
 const gs=remarkGroups(rows.slice(0,2),[a]);assert.equal(gs.length,2);assert.equal(copyText(gs),rows[0].orderId+'\n\n'+rows[1].orderId+'\n广州');
 assert.equal(copyText(gs.slice(1),false),rows[1].orderId);assert.equal(validRules([rule('all','仓')]),false);
});
test('相同备注合并；冲突禁止复制，确认选择后才放行',()=>{
 const os=[rows[1]],a=rule('A','广州',['0001']),b=rule('B','西安',[],['喵速达']);
 assert.equal(remarkGroups(os,[a,{...b,remark:'广州'}])[0].conflict,false);
 const g=remarkGroups(os,[a,b])[0];assert.throws(()=>copyText([g],false));const decisions=new Map([[os[0].key,{signature:g.signature,value:'西安'}]]);
 assert.equal(copyText(remarkGroups(os,[a,b],new Map(),decisions)),os[0].orderId+'\n西安');
});
test('独立 JSON 重开、方案增改删、配置重置与损坏保护',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'order-review-'));t.after(()=>rm(dir,{force:true,recursive:true}));
 const open=(name,init,validate)=>store(path.join(dir,name),init,validate);
 const rules=open('remarks',()=>[],validRules), presets=open('presets',()=>[],validPresets),views=open('view',defaults,validView);
 const r=rule('A','广州',['0001']);await rules.put(0,[r]);const view=defaults();view.global.platform=['喵速达'];view.modes['国补']='platform';view.expanded[id('国补')]=false;
 await views.put(0,view);const p={id:'test',name:'一',view};await presets.put(0,[p]);await presets.put(1,[{...p,name:'二'}]);
 assert.deepEqual((await open('view',defaults,validView).get()).value,view);assert.deepEqual((await presets.get()).value[0].view,view);
 await views.put(1,defaults());await presets.put(2,[]);assert.deepEqual((await open('remarks',()=>[],validRules).get()).value,[r]);await assert.rejects(rules.put(0,[]));
 await writeFile(path.join(dir,'remarks'),'bad');await assert.rejects(rules.get());assert.equal(await readFile(path.join(dir,'remarks'),'utf8'),'bad');
});
test('本机 HTTP：上传、自选列、导入会话清空',async t=>{
 const {start}=await import('../server.js');const s=await start(0);t.after(()=>new Promise(resolve=>s.close(resolve)));
 const base='http://127.0.0.1:'+s.address().port;const f=new FormData();f.append('file',new Blob([bytes]),'test.xlsx');
 const res=await fetch(base+'/api/upload',{method:'POST',body:f});assert.equal(res.status,200);const b=await res.json();
 const post=(route,body)=>fetch(base+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const ctx={token:b.token,sheet:0,header:1,mapping:b.sheets[0].mapping};
 assert.equal((await(await post('orders',ctx)).json()).orders.length,8);await post('clear',ctx);assert.equal((await post('orders',ctx)).status,410);
});

test('已有子节点筛选跨三种展示方式继续生效',()=>{
 const v=defaults();v.local[id('非国补','family','非拼多多')]={platform:['喵速达']};
 v.local[id('非国补','platform','喵速达')]={productCode:['0002']};
 const expected=rows.filter(r=>r.subsidy==='非国补'&&(r.family==='拼多多'||r.platform==='喵速达'&&r.productCode==='0002')).map(r=>r.key);
 for(const mode of ['sku','family','platform']){v.modes['非国补']=mode;assert.deepEqual(tree(rows,v).roots[1].rows.map(r=>r.key),expected);}
});

test('ERP 列名自动映射，国家补贴按完整标签识别，平台站点独立分组',async()=>{
 const source=new ExcelJS.Workbook(),s=source.addWorksheet('模拟 ERP 导出');
 s.addRows([
  ['内部订单号','线上订单号','店铺名称','平台站点','标签','原始线上订单号','商品编码','商品名称','异常类型'],
  ['A','000000000000000001','模拟店','天猫国际直营','小干配,以旧换新·国家补贴,商家配','原订单1','SKU-A','示例商品'],
  ['B','EXAMPLE-2','模拟店','考拉直营','模拟物流； 以旧换新·国家补贴 ','原订单2','SKU-A','示例商品'],
  ['C','EXAMPLE-3','模拟店','淘宝天猫','补入库单,以旧换新·国家补贴申请中','原订单3','SKU-A','示例商品'],
  ['D','EXAMPLE-4','模拟店','拼多多','物流方式调整','原订单4','SKU-A','示例商品'],
  ['E','EXAMPLE-5','模拟店','未知平台','取消国补','原订单5','SKU-A','示例商品'],
 ]);
 const loaded=(await openWorkbook(Buffer.from(await source.xlsx.writeBuffer()))).worksheets[0];
 const inferred=describe(loaded);
 assert.deepEqual(inferred.mapping,{tags:4,productCode:6,productName:7,orderId:1,platform:3,exceptionType:8});
 const data=classify(mappedRows(loaded,inferred.header,inferred.mapping),aliases);
 assert.deepEqual(data.orders.map(r=>[r.orderId,r.platform,r.subsidy,r.family]),[
  ['000000000000000001','天猫国际直营','国补','非拼多多'],
  ['EXAMPLE-2','考拉直营','国补','非拼多多'],
  ['EXAMPLE-3','淘宝天猫','非国补','非拼多多'],
  ['EXAMPLE-4','拼多多','非国补','拼多多'],
  ['EXAMPLE-5','未知平台','国补','非拼多多'],
 ]);
 assert.equal(data.warnings.filter(w=>w.includes('未配置别名')).length,1);
 assert.equal(data.warnings.filter(w=>w.includes('歧义')).length,1);
 const v=defaults();v.modes['国补']='platform';v.modes['非国补']='platform';
 const m=tree(data.orders,v);
 assert.deepEqual(m.roots.map(n=>n.children.map(c=>c.rows[0].platform)),[
  ['天猫国际直营','考拉直营','未知平台'],['淘宝天猫','拼多多'],
 ]);
 assert.equal(copyText(remarkGroups(m.roots[0].children[0].rows,[])),'000000000000000001');
});

test('首轮排除只看异常类型的完整项，在标识校验、分类及去重前生效',()=>{
 const s=new ExcelJS.Workbook().addWorksheet('模拟首筛');
 s.addRows([['标签','商品编码','商品名称','线上订单号','平台','异常类型'],
   ['国补','01','甲','001','京东','特殊单； 线上锁定 '],
   ['','01','甲','001','喵速达',''],
   ['国补','02','乙',1234567890123456,'未知平台','线上锁定'],
   ['线上锁定','03','丙','003','拼多多','锁定订单'],
   ['国补','04','丁','004','京东','已解除线上锁定'],
   ['','05','戊','005','京东','特殊单']]);
 const map=describe(s).mapping;
 const result=classify(mappedRows(s,1,map),aliases);
 assert.deepEqual([result.raw,result.lockedRows,result.valid,result.duplicates],[6,2,4,0]);
 assert.deepEqual(result.orders.map(r=>r.orderId),['001','003','004','005']);
 assert.deepEqual(result.orders[0].platforms,['喵速达']);assert.equal(result.warnings.length,0);
 assert.deepEqual(tree(result.orders,defaults()).roots.map(n=>n.rows.length),[1,3]);
 assert.throws(()=>mappedRows(s,1,{...map,exceptionType:-1}),/异常类型/);
});
test('全表锁定时筛选与复制输入为空，原工作表保留',()=>{
 const s=new ExcelJS.Workbook().addWorksheet('首筛');s.addRows([info.names,['国补','01','样品','001','京东','线上锁定']]);
 const result=classify(mappedRows(s,1,describe(s).mapping),aliases);
 assert.equal(result.lockedRows,1);assert.equal(result.orders.length,0);
 assert.equal(copyText(remarkGroups(result.orders,[])),'');assert.equal(s.getCell('F2').text,'线上锁定');
});
