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
