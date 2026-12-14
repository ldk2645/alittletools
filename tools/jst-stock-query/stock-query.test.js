const test = require('node:test');
const assert = require('node:assert/strict');
const { availableNumber, parseCodes, resultsFor, stockBatches } = require('./stock-query.user.js');

test('accepts Excel cells and common separators without changing SKU spelling or order', () => {
  assert.deepEqual(parseCodes('  009-A\tB_1\r\nC，B_1；d、D ;  '), ['009-A', 'B_1', 'C', 'd', 'D']);
});

test('respects both the input length and number of SKUs per native query', () => {
  assert.deepEqual(stockBatches(['1234', 'a', 'b'], 6), [['1234', 'a'], ['b']]);
  assert.deepEqual(stockBatches(['123456'], 6), [['123456']]);
  assert.throws(() => stockBatches(['1234567'], 6));
  const codes = Array.from({ length: 26 }, (_, index) => `SKU-${index}`);
  assert.deepEqual(stockBatches(codes, 850).map(batch => batch.length), [25, 1]);
});

test('preserves each nonzero warehouse row and identifies all-zero and missing SKUs', () => {
  const results = resultsFor(['A', 'B', 'C'], [
    { code: 'A', warehouse: '一号仓', available: '1,200' },
    { code: 'A', warehouse: '二号仓', available: '-2' },
    { code: 'A', warehouse: '二号仓', available: 5 },
    { code: 'A', warehouse: '三号仓', available: '-0' },
    { code: 'B', warehouse: '四号仓', available: '0.00' },
    { code: 'A-LONG', warehouse: '一号仓', available: 99 }
  ]);
  assert.deepEqual(results, [
    { code: 'A', matched: 4, rows: [
      { warehouse: '一号仓', available: 1200 }, { warehouse: '二号仓', available: -2 }, { warehouse: '二号仓', available: 5 }
    ] },
    { code: 'B', matched: 1, rows: [] },
    { code: 'C', matched: 0, rows: [] }
  ]);
});

test('rejects missing or malformed quantities and nonzero rows without a warehouse', () => {
  assert.equal(availableNumber(''), null);
  assert.equal(availableNumber('12,34'), null);
  assert.equal(availableNumber('—'), null);
  assert.throws(() => resultsFor(['A'], [{ code: 'A', warehouse: '一号仓', available: '—' }]));
  assert.throws(() => resultsFor(['A'], [{ code: 'A', warehouse: '', available: 3 }]));
});

test('warehouse exclusions and stars use SKU and warehouse, independent of stock changes', () => {
  const {stockView} = require('./stock-query.user.js');
  const groups = resultsFor(['A','B'], [
    {code:'A', name:'商品甲', warehouse:'东仓', available:10},
    {code:'A', name:'商品甲', warehouse:'西仓', available:-4},
    {code:'B', name:'商品甲', warehouse:'东仓', available:20}
  ]);
  const hidden = new Set(['西仓']), marked = new Set([JSON.stringify(['A','东仓'])]);
  const view = () => stockView(groups, hidden, marked, true);
  assert.deepEqual(stockView(groups, hidden, marked, false).map(r => r.available), [10,20]);
  groups[0].rows[0].available = 7;
  assert.deepEqual(view().map(r => [r.name,r.available,r.marked]), [['商品甲',7,true]]);
  hidden.add('东仓');
  assert.deepEqual(view(), []);
});

test('CSV quotes names and blocks spreadsheet formulas while retaining negative numbers', () => {
  const {formatRows} = require('./stock-query.user.js');
  assert.equal(formatRows([['商品,"甲"', '=1+1', -3]], ','), '"商品,""甲""",\'=1+1,-3');
});
