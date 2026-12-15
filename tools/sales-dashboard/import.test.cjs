const {test}=require('node:test');
const assert=require('node:assert/strict');
const {collector,parseCSV,dateKey}=require('./import.js');
test('dates are sorted across years and CSV quotes, units and duplicate rows work',()=>{
  const c=collector(2026,1);
  c.sheet(parseCSV('日期,渠道,大类,品类,销售额（元）\n2026-01-01,A,X,Y,"12,000"\n2025/12/31,A,X,Y,3000\n20260101,A,X,Y,8000'),'a');
  assert.deepEqual(c.finish().rows[0].vals,[[0.3],[2]]);
  assert.throws(()=>dateKey('2025/2/29',2026));
});
test('wide date blocks and multiple sheets combine without counting subtotal columns',()=>{
  const c=collector(2026,1);
  c.sheet([['大类','细分品类','1月1日','','1月2日'],['','','A','B','A','B','合计'],['X','Y',1,2,3,4,10]],'a');
  c.sheet([['日期','平台','大类','细分品类','销售额'],[new Date('2026-01-01'),'A','X','Y',5]],'b');
  assert.deepEqual(c.finish().rows[0].vals,[[6,2],[3,4]]);
});
test('legacy HTML is data only and malformed fields are rejected',()=>{
  const c=collector(2026,10000);
  c.legacy('const RAW = {"dates":["2月1日"],"plats":["A"],"rows":[{"cat":"X","sub":"Y","vals":[[0]]}]}; const dates = RAW.dates; throw Error()');
  assert.equal(c.finish().rows[0].vals[0][0],0);
  for(const amount of ['bad',-3])assert.throws(()=>c.sheet([['日期','平台','大类','品类','金额'],['1月1日','P','X','Y',amount]],'a'));
  assert.throws(()=>c.sheet([['日期','平台','大类','品类','金额'],['1月1日','<img>','X','Y',5]],'a'));
});
