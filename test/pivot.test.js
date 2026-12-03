import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPivot } from '../src/pivot.js';
import { toNumber, headersAt } from '../src/workbooks.js';
const data = { headers: ['商品', '来源', '值', '订单'], warnings: [], records: [
  { 商品: 'A', 来源: '甲', 值: 10, 订单: '12345678901234567890' },
  { 商品: 'A', 来源: '甲', 值: 20, 订单: '12345678901234567890' },
  { 商品: 'A', 来源: '乙', 值: 60, 订单: 'B' },
  { 商品: 'B', 来源: '甲', 值: 0, 订单: 'B' },
  { 商品: 'B', 来源: '甲', 值: '', 订单: '' },
  { 商品: 'B', 来源: '甲', 值: 'bad', 订单: 'C' },
] };
const config = { rows: ['商品'], column: '来源', metric: '值', aggregation: 'sum' };
test('sum preserves zero, ignores invalid values, and reconciles row/column/grand totals', () => {
  const r = buildPivot(data, config); assert.equal(r.total, 90); assert.equal(r.recordCount, 6);
  assert.equal(r.rows.find(r => r.labels[0] === 'B').values[1], null);
  assert.equal(r.rows.find(r => r.labels[0] === 'B').total, 0);
  assert.equal(r.invalid, 1); assert.equal(r.blanks, 1);
  assert.equal(r.rows.reduce((n, r) => n + r.total, 0), r.total);
  assert.equal(r.columns.reduce((n, c) => n + c.total, 0), r.total);
});
test('average totals are weighted from underlying valid values', () => {
  const r = buildPivot(data, { ...config, aggregation: 'avg' });
  assert.equal(r.total, 22.5); assert.equal(r.rows.find(r => r.labels[0] === 'A').total, 30);
  assert.equal(r.columns.find(c => c.key === '甲').total, 10);
});
test('distinct counts ignore blanks and do not add group distinct totals', () => {
  const r = buildPivot(data, { ...config, metric: '订单', aggregation: 'distinct' });
  assert.equal(r.total, 3); assert.equal(r.rows.reduce((n, r) => n + r.total, 0), 4);
});
test('record count includes blank numeric cells; numeric filter excludes them', () => {
  assert.equal(buildPivot(data, { ...config, aggregation: 'count', metric: '' }).total, 6);
  const r = buildPivot(data, { ...config, filters: [{ field: '值', op: 'gte', value: '0' }] });
  assert.equal(r.recordCount, 4);
});
test('all filtered out yields null numeric total, zero count, no fake zero values', () => {
  const filters = [{ field: '商品', op: 'eq', value: '不存在' }];
  assert.equal(buildPivot(data, { ...config, filters }).total, null);
  assert.equal(buildPivot(data, { ...config, filters, aggregation: 'count' }).total, 0);
});
test('min/max retain negative and zero correctly', () => {
  const d = { ...data, records: [{ 商品: 'A', 来源: '甲', 值: -4 }, { 商品: 'A', 来源: '甲', 值: 0 }] };
  assert.equal(buildPivot(d, { ...config, aggregation: 'min' }).total, -4);
  assert.equal(buildPivot(d, { ...config, aggregation: 'max' }).total, 0);
});
test('group keys distinguish blanks, placeholder text and separator characters', () => {
  const d = { headers: ['a', 'b', 'n'], warnings: [], records: [{ a: '', b: 'x', n: 1 }, { a: '（空白）', b: 'x', n: 2 }, { a: 'a|b', b: 'c', n: 3 }, { a: 'a', b: 'b|c', n: 4 }] };
  assert.equal(buildPivot(d, { rows: ['a', 'b'], metric: 'n' }).groupCount, 4);
});
test('invalid settings fail explicitly', () => {
  assert.throws(() => buildPivot(data, { ...config, rows: ['missing'] }), /找不到字段/);
  assert.throws(() => buildPivot(data, { ...config, column: '商品' }), /不能同时/);
  assert.throws(() => buildPivot(data, { ...config, filters: [{ field: '值', op: 'gte', value: '' }] }), /有效数字/);
});
test('header names are unique, and numeric parsing distinguishes blank from zero', () => {
  assert.deepEqual(headersAt([['a', 'a', '', '来源文件']], 1), ['a', 'a (2)', '未命名列3', '来源文件 (2)']);
  assert.equal(toNumber('￥1,234.5'), 1234.5); assert.equal(toNumber('0'), 0); assert.equal(toNumber('  '), null); assert.equal(toNumber('10%'), .1);
});
