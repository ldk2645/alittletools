'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Store,validate}=require('./engine');
const {writeBook}=require('./export');
const ExcelJS=require('./vendor/exceljs.min.js');

async function main(){
  fs.mkdirSync('build',{recursive:true});
  const folder=fs.mkdtempSync(path.resolve('build','verify-'));
  const file=path.join(folder,'test.sqlite');
  let data=new Store(file);
  for(const value of ['','   ','中文','x\ty','abc\n','x'.repeat(513)]) assert.throws(()=>validate(value));
  const special=['=2+3','+004','-0001','00001234567890123456789','aBc-D','ABC-D','A<&>"','x'.repeat(512)];
  const base=new Date(2026,10,30,23,59,59,980);
  const first=data.scan('Same',base);
  assert.equal(first.stamp,'2026-11-30 23:59:59.980');
  assert(data.scan('Same').repeat);
  data.remove(first.id);
  assert.equal(data.page().rows[0].repeat,0);
  assert.equal(data.current.uniq,1);
  data.remove(data.page().rows[0].id);
  assert.equal(data.current.uniq,0);
  const n=1005;
  let last;
  for(let i=0;i<n;i++){
    const row=data.scan(special[i%special.length],new Date(+base+i));
    assert.equal(row.repeat,i>=special.length);
    last=row.id;
  }
  assert.equal(data.page(2).rows.length,100);
  assert.equal(data.page(11).rows.length,5);
  assert.equal(data.page(11).rows[4].stamp,first.stamp);
  data.create();
  assert.equal(data.scan(special[0]).repeat,false);
  data.db.close();
  data=new Store(file);
  assert.equal(data.current.id,2);
  assert.equal(data.current.total,1);
  data.select(1);
  data.db.close();
  data=new Store(file);
  assert.equal(data.current.id,1);
  assert.equal(data.current.total,n);
  assert.equal(data.current.uniq,special.length);
  assert.equal(data.page(10).rows[85].stamp,'2026-11-30 23:59:59.999');
  assert.equal(data.page(10).rows[84].stamp,'2026-12-01 00:00:00.000');
  const options={file,batch:1,last,destination:path.join(folder,'test.xlsx')};
  assert.equal(await writeBook(options),n);
  await assert.rejects(writeBook(options),/文件已存在/);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(fs.readFileSync(options.destination));
  const sheet=wb.worksheets[0];
  assert.equal(sheet.rowCount,n+1);
  for(let i=0;i<n;i++){
    const [,seq,sn,date,batch,times]=sheet.getRow(i+2).values;
    assert.deepEqual([seq,sn,+date,batch,times],[i+1,special[i%special.length],Date.UTC(2026,10,30,23,59,59,980)+i,1,Math.floor(i/special.length)+1]);
  }
  data.db.close();
  console.log('PASS 1005 rows, 11 pages, batch restore, month boundary, text SN, repeated scans, no overwrite');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
