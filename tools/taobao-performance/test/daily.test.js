import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Excel from 'exceljs';
import {readReport} from '../src/report.js';
import {applyDailyNotes, noteId} from '../src/daily-notes.js';

async function sample(records) {
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet('模拟日报');
  sheet.addRow(['四级经营者','平台','商品名称','订单标识','销量','销售额(元)','履约毛利','部门毛利',
    '平台扣罚','物流费用(元)','仓储服务费','商品成本','进销毛利(元)','原始订单号','调拨操作费']);
  for (const record of records) sheet.addRow(['甲','模拟平台', ...record]);
  return readReport(await book.xlsx.writeBuffer());
}

test('正向进销低与退货负毛利分开核实，盈利型号及单独费用不误标', async () => {
  const book = await sample([
    ['A','正向订单',1,90,-4,-5,0,4,2,100,-10],
    ['A','逆向订单',-1,-60,-6,-6,0,5,2,-65,5],
    ['B','正向订单',2,190,40,39,0,3,1,200,-10],
    ['B','逆向订单',-1,-90,-6,-6,0,4,2,-93,3],
    ['C','正向订单',1,100,-5,-6,0,5,1,110,-10],
    ['C','调整列',0,0,-1,-1,0,0,0,0,0,'资金利息调整'],
    ['D','正向订单',1,100,-3,-4,0,4,2,90,10]
  ]);
  const rows = book.reports[0].rows;
  assert.deepEqual(rows.map(row=>row.daily.summary), ['进销低+退货亏损','','进销低','毛利为负，待核查']);
  assert.equal(rows[0].daily.breakdown[1].fulfillment,-6);
  assert.equal(rows[2].daily.breakdown[1].fulfillment,-1);
  assert.equal(rows[2].loss,'资金利息调整');
});

test('利息冲回展示正值，调拨计入仓储一次，只有退货时保留订单证据边界', async () => {
  const book = await sample([
    ['A','正向订单',1,100,10,8,0,5,2,80,20],
    ['A','逆向订单',-1,-100,-25,-25,0,6,2,-80,-20],
    ['A','调整列',0,0,2,2,0,0,0,0,0,'资金利息调整'],
    ['B','逆向订单',-1,-50,-8,-8,0,3,2,-48,-2,'001'],
    ['B','调整列',0,0,-4,-2,-2,0,0,0,0,'账单扣罚'],
    ['C','调整列',0,0,-2,-2,0,2,2,0,0,'调拨费用自动调整列',2],
    ['D','调整列',0,0,-0.08,-0.08,0,0.08,0.08,0,0,'',0.08]
  ]);
  const [a,b,c,d] = book.reports[0].rows;
  assert.equal(a.daily.summary,'资金利息调整+退货亏损');
  assert.equal(a.daily.breakdown.find(item=>item.key==='interest').fulfillment,2);
  assert.equal(b.daily.summary,'退货亏损');
  assert.equal(b.penaltyNote,'');
  assert.equal(b.lossAnalysis.orders[0].reasons.length,0);
  assert.equal(c.daily.summary,'调拨费调整');
  assert.equal(c.fulfillment,-2);
  assert.equal(c.logistics,2);
  assert.equal(d.daily.summary,'');
  assert.equal(d.daily.breakdown[0].fulfillment,-0.08);
});

test('同一型号的本地日报标签只匹配指定文件和经营范围，正毛利保持原值', async t => {
  const dir = await mkdtemp(join(tmpdir(),'daily-notes-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const data = await sample([['A','逆向订单',-1,-50,10,10,0,5,2,-70,20]]);
  const id = noteId('one','甲','模拟平台','A');
  await writeFile(join(dir,'日报批注.json'), JSON.stringify({version:1,notes:{[id]:{reason:'退货亏损'}}}));
  data.workbookId = 'two';
  await applyDailyNotes(data,dir);
  const row = data.reports[0].rows[0];
  assert.equal(row.daily.reason,undefined);
  data.workbookId = 'one';
  data.reports[0].owner='乙';
  await applyDailyNotes(data,dir);
  assert.equal(row.daily.reason,undefined);
  data.reports[0].owner='甲';
  await applyDailyNotes(data,dir);
  assert.equal(row.daily.reason,'退货亏损');
  assert.equal(row.daily.summary,'');
  assert.equal(row.loss,'');
  assert.equal(row.fulfillment,10);
});
