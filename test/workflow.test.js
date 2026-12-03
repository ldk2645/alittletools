import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import ExcelJS from 'exceljs';
import { parseFiles, catalog, selectRows, schema } from '../src/workbooks.js';
import { buildPivot } from '../src/pivot.js';
import { exportWorkbook } from '../src/export.js';
const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const config = { rows: ['商品名称', '颜色及规格'], column: '来源文件', metric: '数量', aggregation: 'sum', filters: [] };
async function samples() {
  const names = (await readdir(folder)).filter(n => ['抖音.xlsx', '京东.xlsx', '生态链.xlsx', '天猫.xlsx'].includes(n)).sort();
  return Promise.all(names.map(async name => ({ name, buffer: await readFile(path.join(folder, name)) })));
}
test('all four real samples select raw detail sheets and reconcile to existing pivots', async () => {
  const d = await parseFiles(await samples()); d.id = 'test';
  const cat = catalog(d); assert.equal(cat.files.length, 4);
  for (const f of d.files) {
    const selected = cat.selections.find(s => s.fileId === f.id);
    const sheet = f.sheets.find(s => s.id === selected.sheetId);
    assert.equal(sheet.kind, 'detail'); assert.equal(selected.headerRow, 1);
    const originalPivot = f.sheets.find(s => s.kind === 'pivot');
    if (originalPivot) {
      const result = buildPivot(selectRows(d, [selected]), { ...config, column: '' });
      let product = ''; const expected = new Map();
      for (const row of originalPivot.matrix.slice(originalPivot.headerRow)) {
        if (!row || row[0] === '总计' || row[0] === '合计') continue;
        if (row[0]) product = row[0];
        if (row[1]) expected.set(JSON.stringify([product, row[1]]), Number(row[2]));
      }
      assert.deepEqual(new Map(result.rows.map(r => [r.key, r.total])), expected, f.name);
    }
  }
  const data = selectRows(d, cat.selections), result = buildPivot(data, config);
  assert.equal(data.records.length, 125); assert.equal(result.total, 125);
  assert.deepEqual(Object.fromEntries(result.columns.map(c => [c.key, c.total])), { 京东: 5, 天猫: 1, 抖音: 12, 生态链: 107 });
  const headers = schema(data).headers;
  assert.equal(headers.find(h => h.name === '线上订单号').numeric, false);
  assert.equal(headers.find(h => h.name === '数量').numeric, true);
  assert.ok(data.records.some(r => String(r['线上订单号']).length >= 19));
});
test('export retains totals, color marks, notes, exact order strings and workbook readability', async () => {
  const d = await parseFiles(await samples()); d.id = 'test';
  const data = selectRows(d, catalog(d).selections), result = buildPivot(data, config);
  const key = result.rows[0].key;
  const bytes = await exportWorkbook(result, data, { [key]: { status: 'registered', note: '测试登记备注' } });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes);
  assert.deepEqual(wb.worksheets.map(s => s.name), ['透视结果', '筛选后明细', '统计口径']);
  const summary = wb.getWorksheet('透视结果');
  assert.equal(summary.getRow(1).getCell(8).value, '登记状态');
  assert.equal(summary.getRow(2).getCell(8).value, '已登记');
  assert.equal(summary.getRow(2).getCell(9).value, '测试登记备注');
  for (let column = 1; column <= 9; column++) {
    assert.equal(summary.getRow(2).getCell(column).fill.fgColor.argb, 'FF185C37');
    assert.equal(summary.getRow(2).getCell(column).font.color.argb, 'FFFFFFFF');
  }
  assert.equal(summary.getRow(3).getCell(8).value, '未登记');
  assert.equal(summary.getRow(summary.rowCount).getCell(7).value, 125);
  assert.equal(summary.views[0].ySplit, 1);
  const detail = wb.getWorksheet('筛选后明细'); assert.equal(detail.rowCount, 126);
  const orderCol = data.headers.indexOf('线上订单号') + 1;
  for (let i = 0; i < data.records.length; i++) assert.equal(detail.getRow(i + 2).getCell(orderCol).value, data.records[i]['线上订单号']);
});
test('HTTP flow handles multipart upload, filtering, drilldown, export and invalid inputs', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'journal-workflow-'));
  process.env.JOURNAL_DATA_DIR = dataDir;
  const { startServer } = await import('../server.js');
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const server = await startServer(0, false); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body, extra = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body) });
  const inputs = await samples(); const form = new FormData(); inputs.forEach(input => form.append('files', new Blob([input.buffer]), input.name));
  let response = await fetch(base + '/api/upload', { method: 'POST', body: form }); assert.equal(response.status, 200);
  const uploaded = await response.json(); assert.equal(uploaded.files.length, 4); assert.equal(uploaded.files[0].name, inputs[0].name);
  response = await post('/api/samples', {}); assert.equal(response.status, 200); const cat = await response.json();
  const body = { datasetId: cat.id, selections: cat.selections, config };
  response = await post('/api/schema', body); assert.equal((await response.json()).recordCount, 125);
  response = await post('/api/pivot', body); const result = await response.json(); assert.equal(result.total, 125);
  response = await post('/api/details', { ...body, rowKey: result.rows[0].key }); const details = await response.json(); assert.equal(details.total, result.rows[0].recordCount);
  const filtered = { ...body, config: { ...config, filters: [{ field: '来源文件', op: 'eq', value: '京东' }] } };
  response = await post('/api/pivot', filtered); assert.equal((await response.json()).total, 5);
  response = await post('/api/export', body); assert.equal(response.status, 200); assert.ok((await response.arrayBuffer()).byteLength > 10000);
  response = await post('/api/file-pivots', body); assert.equal(response.status, 200); const separate = await response.json();
  assert.equal(separate.cards.length, 4); assert.equal(separate.cards.reduce((sum, c) => sum + c.result.total, 0), 125);
  response = await post('/api/export-files', body); assert.equal(response.status, 200);
  const allFiles = new ExcelJS.Workbook(); await allFiles.xlsx.load(Buffer.from(await response.arrayBuffer()));
  assert.equal(allFiles.worksheets.length, 12); assert.equal(allFiles.getWorksheet('抖音_筛选后明细').rowCount, 13);
  response = await post('/api/pivot', { ...body, config: { ...config, metric: '不存在' } }); assert.equal(response.status, 400);
  response = await post('/api/pivot', { ...body, datasetId: 'expired' }); assert.equal(response.status, 410);
  response = await post('/api/samples', {}, { Origin: 'https://example.com' }); assert.equal(response.status, 403);
  const bad = new FormData(); bad.append('files', new Blob(['bad']), 'bad.xlsx');
  response = await fetch(base + '/api/upload', { method: 'POST', body: bad }); assert.equal(response.status, 400);
  assert.equal((await fetch(base)).status, 200);
});
