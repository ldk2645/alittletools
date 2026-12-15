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

test('fold by SKU after warehouse and star filters, aggregate repeated warehouses before ranking', () => {
  const {stockView, productViews} = require('./stock-query.user.js');
  const groups = resultsFor(['1','2'], [['1','A',5],['1','B',9],['1','C',8],['1','A',6],['1','D',-1],['2','A',3]]
    .map(([code,warehouse,available]) => ({code,warehouse,available,name:'同名商品'})));
  const rows = stockView(groups,new Set(),new Set(),false);
  const top = productViews(rows,'top');
  assert.deepEqual(top.map(p=>p.total),[27,3]);
  assert.deepEqual(top.map(p=>p.details.map(r=>r.available)),[[11,9],[3]]);
  const mixed = productViews(rows,'total',new Map([['2','all']]));
  assert.deepEqual(mixed.map(p=>p.details.length),[0,1]);
  assert.equal(productViews(rows,'all')[0].details.length,5);
  const filtered = stockView(groups,new Set(['A']),new Set(['["1","A"]','["1","C"]']),true);
  assert.deepEqual(productViews(filtered,'total').map(p=>p.total),[8]);
});

test('ties retain source order and negative warehouses remain in the total', () => {
  const {productViews} = require('./stock-query.user.js');
  const rows = [4,4,4,-3].map((available,i)=>({code:'x',warehouse:String(i),available}));
  const [item] = productViews(rows,'top');
  assert.equal(item.total,9);
  assert.deepEqual(item.details.map(r=>r.warehouse),['0','1']);
  assert.deepEqual(productViews([],'total'),[]);
});
