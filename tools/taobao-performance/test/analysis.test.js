import test from 'node:test';
import assert from 'node:assert/strict';
import Excel from 'exceljs';
import {readReport} from '../src/report.js';

const heads=['四级经营者','平台','商品名称','订单标识','销量','销售额(元)','履约毛利','部门毛利','平台扣罚','物流费用(元)','仓储服务费','原始订单号','商品成本','进销毛利(元)'];
async function data(records,headers=heads){
 const book=new Excel.Workbook(),s=book.addWorksheet('模拟绩效');s.addRow(headers);
 for(const row of records)s.addRow(['甲','模拟平台',...row]);
 return (await readReport(await book.xlsx.writeBuffer())).reports[0].rows;
}
test('模型净差额与订单独立：正逆向抵销、同单跨型号、零成本、前导零',async()=>{
 const id='000000000000000000123';
 const rows=await data([['A','正向订单',1,100,-9,-8,0,8,3,id,110,-10],['A','逆向订单',-1,-100,9,8,0,0,0,id,-110,10],['A','正向订单',1,120,5,4,0,0,0,'002',100,20],['B','正向订单',1,90,1,-2,0,3,1,id,100,-10],['C','正向订单',1,10,10,10,0,0,0,'003',0,10]]);
 assert.equal(rows[0].lossAnalysis.trade,20);assert.deepEqual(rows[0].lossAnalysis.confirmed,[]);assert.deepEqual(rows[0].lossAnalysis.orders[0].refs,[2,3]);
 const b=rows[1].lossAnalysis;assert.equal(b.orders[0].id,id);assert.deepEqual(b.confirmed,['进销亏损']);assert.equal(b.fulfillmentGap,11);assert.equal(b.departmentGap,8);
 assert.equal(rows[2].lossAnalysis.comparableCost,0);
});
test('缺项、单价、错口径不能推算；损坏单号和仅退货不确认为亏损订单',async()=>{
 const [a]=await data([['A','正向订单',1,50,1,0,0,0,0,12345678901234568,null,10],['A','逆向订单',-1,-8,-2,-1,0,0,0,'0002',-4,-4],['A','调整列',0,0,-0.32,-0.32,0,0,0,'调整:资金利息',0,0],['A','正向订单',1,120,1,1,0,0,0,null,80,3]]);
 assert.equal(a.lossAnalysis.trade,null);assert.equal(a.lossAnalysis.covered,2);assert.equal(a.lossAnalysis.orders[0].status,'仅逆向或调整线索');assert.equal(Object.keys(a.lossAnalysis.issues).length,3);
 const [b]=await data([['A','正向订单',1,100,5,4,0,0,0,'09',55,45]],heads.map(h=>h==='商品成本'?'采购单价':h));
 assert.equal(b.lossAnalysis.trade,null);assert.deepEqual(b.lossAnalysis.orders[0].reasons,[]);
});
