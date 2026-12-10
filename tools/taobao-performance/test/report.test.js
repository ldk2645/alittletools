import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import Encryptor from 'xlsx-populate/lib/Encryptor.js';
import { readReport } from '../src/report.js';

async function sample() {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('封面').addRow(['说明']);
  const sheet = book.addWorksheet('绩效明细');
  sheet.addRow(['导出信息']);
  sheet.addRow(['四级经营者', '平台', '商品名称', '订单标识', '销量', '销售额(元)', '履约毛利', '部门毛利', '扣罚(元)', '平台扣罚', '物流费用(元)', '仓储服务费', 'ERP订单号', '扣罚说明']);
  sheet.addRow(['甲', '淘宝天猫', '型号 A', '正向订单', '3', '399.99', 36.15, 30.25, null, null, 18, 6]);
  sheet.addRow(['甲', '淘宝天猫', '型号 A', '逆向订单', -1, -133.33, -12.05, -10.25, null, null, 9.5, 9.5]);
  sheet.addRow(['甲', '淘宝天猫', '型号 B', '调整列', 0, 0, -21, -11, -10, -10, 0, 0, '测试:资金利息', '示例原因']);
  sheet.addRow(['甲', '淘宝天猫', '型号 C', '调整列', 0, 0, -0.32, -0.16, 0, 0, 0.16, 0.16]);
  sheet.addRow(['甲', '天猫超市', '型号 A', '正向订单', 1, 199, 10, 8]);
  sheet.addRow(['乙', '淘宝天猫', '型号 A', '正向订单', 1, 99, 5, 4]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

test('按经营者、平台和型号汇总，净销量与退货分别统计', async () => {
  const data = await readReport(await sample());
  assert.equal(data.reports.length, 3);
  assert.equal(data.hasOtherFees, false);
  const { rows, total, sourceRows } = data.reports.find(r => r.owner === '甲' && r.platform === '淘宝天猫');
  assert.equal(sourceRows, 4);
  assert.deepEqual(rows.map(row => row.model), ['型号 A', '型号 B', '型号 C']);
  assert.equal(total.units, 2);
  assert.equal(total.sales, 266.66);
  assert.equal(total.fulfillment, 2.78);
  assert.equal(total.department, 8.84);
  assert.equal(total.penalty, -10);
  assert.equal(total.returns, 1);
  assert.equal(total.logistics, 27.66);
  assert.equal(total.warehouse, 15.66);
  assert.ok(Math.abs(total.fulfillmentMargin - 2.78 / 266.66) < 1e-10);
  assert.equal(rows[1].fulfillmentMargin, null);
  assert.equal(rows[1].loss, '资金利息调整+平台扣罚');
  assert.equal(rows[1].penaltyNote, '示例原因');
  assert.equal(rows[2].loss, '');
});

test('加密工作簿可导入，缺少密码或密码错误时返回明确提示', async () => {
  const encrypted = new Encryptor().encrypt(await sample(), 'synthetic-password');
  await assert.rejects(readReport(encrypted), /请输入/);
  await assert.rejects(readReport(encrypted, 'wrong-password'), /密码/);
  assert.equal((await readReport(encrypted, 'synthetic-password')).reports.length, 3);
});

test('缺少明细表头时给出源文件提示', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('无关表').addRow(['平台', '销量']);
  await assert.rejects(readReport(Buffer.from(await book.xlsx.writeBuffer())), /找不到绩效汇总明细表/);
});
