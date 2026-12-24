import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { calendarDay } from '../src/dates.js';
import { buildPivot } from '../src/pivot.js';
import { catalog, parseFiles } from '../src/workbooks.js';
import { buildFilePivots } from '../src/file-pivots.js';

const field = '下单时间';
const config = { rows: ['商品名称'], metric: '数量', aggregation: 'sum' };
const range = (start, end) => ({ ...config, dateRange: { field, start, end } });

test('calendar days support Excel epochs, timestamp and text formats without time-zone rollover', () => {
  for (const value of ['2024/2/29 23:59:59', '2024年2月29日', '2024.02.29', 20240229,
    '2024-02-29T00:00:00+08:00', new Date('2024-02-29T00:00:00Z'), 45351.9])
    assert.equal(calendarDay(value, field), '2024-02-29');
  assert.equal(calendarDay(0, field, true), '1904-01-01');
  for (const invalid of ['', null, '2025-02-29', '2024-02-29 24:12', 60, '2024-13-01'])
    assert.equal(calendarDay(invalid, field), '');
  assert.equal(calendarDay(45351, '数量'), '');
});

test('inclusive and open ranges intersect other filters and retain old configs when cleared', () => {
  const records = ['2024-02-28', '2024-02-29 00:00:00', '2024-02-29 23:59:59', '2024-03-01', 'bad', '']
    .map((v,i) => ({ 商品名称: 'A', 数量: i + 1, [field]: v }));
  const data = { records, headers: Object.keys(records[0]), warnings: [] };
  const single = range('2024-02-29', '2024-02-29');
  const result = buildPivot(data, single);
  assert.equal(result.total, 5);
  assert.match(result.warnings[0], /2 条/);
  assert.equal(buildPivot(data, { ...single, filters: [{ field: '数量', op: 'gte', value: 3 }] }).total, 3);
  assert.equal(buildPivot(data, range('2024-02-29')).total, 9);
  assert.equal(buildPivot(data, range('', '2024-02-29')).total, 6);
  assert.equal(buildPivot(data, range('2025-01-01')).recordCount, 0);
  assert.deepEqual(buildPivot(data, range('', '')), buildPivot(data, config));
  assert.throws(() => buildPivot(data, range('2024-03-01', '2024-02-29')), /晚于/);
  assert.throws(() => buildPivot(data, range('2024-02-30')), /日期无效/);
  assert.throws(() => buildPivot(data, { ...config, dateRange: { field: '未知' } }), /找不到日期/);
});

test('file pivots respect each workbook date system and individual ranges', async () => {
  const files = [];
  for (const use1904 of [true, false]) {
    const wb = new ExcelJS.Workbook();
    wb.properties.date1904 = use1904;
    wb.addWorksheet('订单').addRows([['商品名称', '数量', field], ['A', 1, use1904 ? 43889 : 45351], ['B', 2, new Date('2024-03-01T23:59:59Z')]]);
    files.push({ name: String(use1904) + '.xlsx', buffer: await wb.xlsx.writeBuffer() });
  }
  const dataset = await parseFiles(files);
  const cards = buildFilePivots(dataset, catalog(dataset).selections, { f0: range('', '2024-02-29'), f1: range('2024-03-01') });
  assert.deepEqual(cards.map(c => c.result.total), [1, 2]);
  for (const c of cards) assert.deepEqual(c.schema.headers.find(h => h.name === field).dates,
    { min: '2024-02-29', max: '2024-03-01', count: 2 });
});

test('uploaded date range matches file pivot, drilldown, exported detail and settings', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'journal-date-filter-'));
  const previous = process.env.JOURNAL_DATA_DIR;
  process.env.JOURNAL_DATA_DIR = dir;
  t.after(async () => {
    if (previous === undefined) delete process.env.JOURNAL_DATA_DIR;
    else process.env.JOURNAL_DATA_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  });
  const { startServer } = await import('../server.js');
  const server = await startServer(0, false);
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const book = new ExcelJS.Workbook();
  book.addWorksheet('订单').addRows([['商品名称', '数量', field], ['A', 2, '2024-02-29 23:59:59'], ['A', 4, '2024-03-01']]);
  const form = new FormData();
  form.append('files', new Blob([await book.xlsx.writeBuffer()]), 'test.xlsx');
  const { id, selections } = await (await fetch(base + '/api/upload', { method: 'POST', body: form })).json();
  const body = { datasetId: id, selections, configs: { f0: range('', '2024-02-29') } };
  const { cards: [card] } = await (await post('/api/file-pivots', body)).json();
  assert.equal(card.result.total, 2);
  const detail = await (await post('/api/details', { ...body, fileId: 'f0', config: card.config, rowKey: card.result.rows[0].key })).json();
  assert.deepEqual(detail.rows.map(r => r.数量), [2]);
  const exported = new ExcelJS.Workbook();
  await exported.xlsx.load(await (await post('/api/export-files', body)).arrayBuffer());
  const [, rows, settings] = exported.worksheets;
  assert.equal(rows.rowCount, 2);
  assert.equal(rows.getCell('B2').value, 2);
  const values = Object.fromEntries(settings.getSheetValues().slice(1).map(r => [r[1], r[2]]));
  assert.equal(values['日期字段'], field);
  assert.equal(values['结束日期（含）'], '2024-02-29');
});
