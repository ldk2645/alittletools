import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { parseFiles, catalog } from '../src/workbooks.js';
import { buildFilePivots } from '../src/file-pivots.js';
import { exportFilesWorkbook } from '../src/export.js';
import { markStorageKey, fitWidths } from '../public/table-layout.js';

async function inputs() {
  return Promise.all(['抖音.xlsx', '京东.xlsx', '生态链.xlsx', '天猫.xlsx'].map(async name => ({ name, buffer: await readFile(new URL('../../' + name, import.meta.url)) })));
}
test('each imported file owns its totals and registration, including identical product groups', async () => {
  const dataset = await parseFiles(await inputs());
  const cards = buildFilePivots(dataset, catalog(dataset).selections);
  assert.deepEqual(Object.fromEntries(cards.map(c => [c.fileName, c.result.total])), { '抖音.xlsx': 12, '京东.xlsx': 5, '生态链.xlsx': 107, '天猫.xlsx': 1 });
  assert.ok(cards.every(c => c.result.config.column === ''));
  const jd = cards.find(c => c.fileName === '京东.xlsx'), eco = cards.find(c => c.fileName === '生态链.xlsx');
  const key = jd.result.rows[0].key, ecoIndex = eco.result.rows.findIndex(r => r.key === key);
  assert.ok(ecoIndex >= 0); assert.notEqual(markStorageKey(jd), markStorageKey(eco));
  const output = await exportFilesWorkbook(cards, { [jd.fileId]: { [key]: { status: 'registered', note: '只登记京东文件' } } });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(output);
  assert.equal(wb.worksheets.length, 12);
  const j = wb.getWorksheet('京东_透视结果'), e = wb.getWorksheet('生态链_透视结果');
  assert.equal(j.getRow(2).getCell(4).value, '已登记'); assert.equal(j.getRow(2).getCell(5).value, '只登记京东文件');
  assert.equal(e.getRow(ecoIndex + 2).getCell(4).value, '未登记');
  assert.equal(j.getRow(j.rowCount).getCell(3).value, 5); assert.equal(e.getRow(e.rowCount).getCell(3).value, 107);
});
test('file registration identity survives batch reordering and single-file import', async () => {
  const files = await inputs();
  const original = await parseFiles(files), reversed = await parseFiles([...files].reverse());
  const a = buildFilePivots(original, catalog(original).selections), b = buildFilePivots(reversed, catalog(reversed).selections);
  for (const card of a) assert.equal(markStorageKey(card), markStorageKey(b.find(c => c.fileName === card.fileName)));
  const single = await parseFiles([files[2]]);
  assert.equal(markStorageKey(a[2]), markStorageKey(buildFilePivots(single, catalog(single).selections)[0]));
});
test('changing one file or supplying an invalid configuration does not contaminate other file results', async () => {
  const dataset = await parseFiles(await inputs()), selections = catalog(dataset).selections;
  const cards = buildFilePivots(dataset, selections), first = cards[0];
  const configs = { [first.fileId]: { ...first.config, filters: [{ field: '数量', op: 'gte', value: 100 }] } };
  const filtered = buildFilePivots(dataset, selections, configs);
  assert.equal(filtered[0].result.recordCount, 0); assert.equal(filtered[2].result.total, 107);
  const invalid = buildFilePivots(dataset, selections, { [first.fileId]: { ...first.config, rows: ['不存在的字段'] } });
  assert.match(invalid[0].error, /找不到字段/); assert.equal(invalid[1].result.total, 5); assert.equal(invalid[3].result.total, 1);
});
test('adaptive widths fit desktop and compact windows while preserving readable minimum widths', () => {
  const preferred = [40, 510, 330, 90, 142], minimum = [40, 130, 110, 70, 110], flexible = [false, true, true, false, false];
  for (const available of [420, 560, 960, 1440]) {
    const widths = fitWidths(preferred, minimum, flexible, available);
    assert.ok(widths.every((w, i) => Number.isFinite(w) && w >= minimum[i] - .01));
    assert.ok(Math.abs(widths.reduce((a, b) => a + b, 0) - Math.max(available, 460)) < .1);
  }
});
test('long similar filenames retain distinct, recognizable worksheet names and automatic column widths', async () => {
  const source = (await inputs())[0];
  const files = await parseFiles(['A', 'B'].map(suffix => ({ ...source, name: '渠道[订单]' + '很长的文件名'.repeat(8) + suffix + '.xlsx' })));
  const cards = buildFilePivots(files, catalog(files).selections);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await exportFilesWorkbook(cards));
  const names = wb.worksheets.map(s => s.name);
  assert.equal(new Set(names).size, 6); assert.ok(names.every(n => n.length <= 31 && !/[\\/*?:\[\]]/.test(n)));
  assert.equal(names.filter(n => n.includes('透视结果')).length, 2);
  const summary = wb.worksheets[0];
  assert.ok(summary.getColumn(1).width > summary.getColumn(3).width);
  assert.ok(summary.columns.every(c => c.width >= 12 && c.width <= 54));
});
