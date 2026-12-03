import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createPreferenceStore } from '../src/filter-memory.js';

test('ordered preference patches preserve unrelated edits and reject invalid replacements', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'journal-filters-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'prefs.json'), store = createPreferenceStore(file);
  await Promise.all([store.update({ type: 'view', key: 'searchInput', value: '风扇' }),
    store.update({ type: 'products', files: 'all', changes: [{ name: '', visible: false }, { name: '__proto__', visible: false }] })]);
  await assert.rejects(store.update({ type: 'conditions', files: 'all', conditions: [{ field: '数量', op: 'gte', value: 'abc' }] }));
  const prefs = await createPreferenceStore(file).read();
  assert.equal(prefs.view.searchInput, '风扇'); assert.deepEqual(prefs.hidden, ['', '__proto__']);
});

async function serve(t, dir) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', "import {startServer} from './server.js'; const s = await startServer(0, false); process.send(s.address().port);"], {
    cwd: new URL('../', import.meta.url), env: { ...process.env, JOURNAL_DATA_DIR: dir }, stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  const closed = once(child, 'exit');
  const close = async () => { if (child.exitCode == null && child.signalCode == null) child.kill(); await closed; };
  t.after(close);
  const [port] = await Promise.race([once(child, 'message'), closed.then(() => { throw Error('服务提前退出'); })]);
  const base = 'http://127.0.0.1:' + port;
  return { close, async post(route, body, binary = false) {
    const form = body instanceof FormData;
    const response = await fetch(base + route, { method: 'POST', headers: form ? undefined : { 'Content-Type': 'application/json' }, body: form ? body : JSON.stringify(body) });
    assert.equal(response.status, 200);
    return binary ? Buffer.from(await response.arrayBuffer()) : response.json();
  } };
}
async function batch(names, extra = 0) {
  const body = new FormData();
  for (const name of names) {
    const wb = new ExcelJS.Workbook(), sheet = wb.addWorksheet('明细');
    sheet.addRows([['商品名称', '颜色及规格', '发货仓', '数量'], ['A', '白', '东仓', 10 + extra], ['A', '黑', '东仓', 5], ['B', '蓝', '东仓', 3], ['C', '白', '东仓', 2]]);
    body.append('files', new Blob([await wb.xlsx.writeBuffer()]), name + '.xlsx');
  }
  return body;
}
test('restart restores global rules, a selected subset and a single-file exception, including drilldown and XLSX', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'journal-restart-'));
  try {
    const first = await serve(t, dir);
    const change = (files, name, visible) => first.post('/api/preferences/update', { type: 'products', files, changes: [{ name, visible }] });
    await first.post('/api/upload', await batch(['甲', '乙', '丙']));
    await change('all', 'A', false);
    await change(['甲.xlsx', '乙.xlsx'], 'B', false);
    await change(['乙.xlsx'], 'A', true);
    await first.post('/api/preferences/update', { type: 'conditions', files: ['甲.xlsx'], conditions: [{ field: '数量', op: 'gte', value: '3' }] });
    await first.post('/api/preferences/update', { type: 'view', key: 'markFilter', value: 'registered' });
    await first.close();
    const second = await serve(t, dir);
    const saved = await second.post('/api/preferences/read', {});
    assert.equal(saved.view.markFilter, 'registered');
    const cat = await second.post('/api/upload', await batch(['乙', '甲', '丙', '新表'], 4));
    const body = { datasetId: cat.id, selections: cat.selections };
    const { cards } = await second.post('/api/file-pivots', body);
    const byName = Object.fromEntries(cards.map(c => [c.fileName, c]));
    assert.deepEqual(cards.map(c => c.result.total), [21, null, 5, 5]);
    assert.deepEqual(byName['甲.xlsx'].products.values, ['A', 'B', 'C']);
    const c = byName['丙.xlsx'];
    const config = { ...c.config, rows: ['发货仓'], aggregation: 'avg' };
    const { cards: averaged } = await second.post('/api/file-pivots', { ...body, configs: { [c.fileId]: config } });
    const result = averaged.find(v => v.fileId === c.fileId).result;
    assert.equal(result.total, 2.5);
    const detail = await second.post('/api/details', { ...body, selections: c.selections, fileId: c.fileId, config, rowKey: result.rows[0].key });
    assert.deepEqual(detail.rows.map(r => r['商品名称']), ['B', 'C']);
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(await second.post('/api/export-files', body, true));
    assert.equal(out.getWorksheet('甲_筛选后明细').rowCount, 1);
    assert.equal(out.getWorksheet('丙_筛选后明细').rowCount, 3);
    assert.equal(out.getWorksheet('乙_透视结果').lastRow.getCell(3).value, 21);
    assert.ok(out.getWorksheet('丙_统计口径').getSheetValues().some(r => r?.[1] === '隐藏商品' && r[2] === 'A'));
    await second.post('/api/preferences/update', { type: 'products', files: 'all', changes: [{ name: 'A', visible: false }, { name: 'B', visible: true }] });
    const updated = await second.post('/api/file-pivots', body);
    assert.deepEqual(updated.cards.map(c => c.result.total), [5, 3, 5, 5]);
    await second.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
