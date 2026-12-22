'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Library} = require('./engine');
const Excel = require('./vendor/exceljs.min');
async function setup() {
  const dir = await fs.mkdtemp(path.join(__dirname,'build','export-'));
  const lib = new Library();
  async function create(sub,protect=false) {
    const folder=path.join(dir,sub);
    await fs.mkdir(folder);
    const file=path.join(folder,'入库表.xlsx');
    const wb=new Excel.Workbook();
    const s=wb.addWorksheet('清单 & 01');
    s.addRows([['货品'],['产品型号','SN','SN'],['第一种','001/abc','Z-9'],['第二种','001/abc','001/AbC'],
      ['第三种',35],['第四种','=X&Y'],['未录入','未扫'],['备注']]);
    s.getCell('B5').numFmt='00000';
    s.getCell('C8').value={formula:'1+2',result:3};
    s.getCell('B9').numFmt='@';
    s.getCell('B18').numFmt='@';
    wb.addWorksheet('其他').addRows([['不含串码'],['保持不变']]);
    const second=wb.addWorksheet('第二页');
    second.getCell('AA3').value='序列号';
    second.getCell('AA4').value='001/ABC';
    second.getCell('AA5').value='003';
    if(protect) await second.protect('test',{spinCount:1});
    await fs.writeFile(file,await wb.xlsx.writeBuffer(),{flag:'wx'});
    return file;
  }
  const run=(mode,includeMarked=false,destination=dir)=>lib.handle({action:'export',mode,includeMarked,destination});
  return {lib,dir,create,run};
}
async function read(file) {
  const wb=new Excel.Workbook();
  await wb.xlsx.load(await fs.readFile(file));
  return wb;
}
test('同名文件、多表、多 SN 列、格式空行、公式及文本值',async()=>{
  const {lib,dir,create,run}=await setup();
  const a=await create('北'), b=await create('南');
  const before=await fs.readFile(a);
  assert.equal((await lib.add([a,b])).errors.length,0);
  for (const code of ['001/Abc','001/ABC','00035','=X&Y','未匹配']) lib.scan(code);
  const result=await run('copy');
  assert.equal(result.ok,true,result.message);
  assert.equal(result.cells,10);
  assert.equal(result.files,2);
  assert.equal(result.sheets,4);
  const out=path.join(dir,(await fs.readdir(dir)).find(f=>f.startsWith('已追加SN')));
  const copies=await fs.readdir(out);
  assert.equal(copies.length,2);
  for(const copy of copies) {
    const wb=await read(path.join(out,copy)), s=wb.worksheets[0];
    assert.deepEqual(['B9','C9','B10','B11'].map(c=>s.getCell(c).value),['001/abc','001/AbC','00035','=X&Y']);
    assert.equal(s.getCell('C8').formula,'1+2');
    assert.equal(s.getCell('B9').numFmt,'@');
    assert.equal(wb.worksheets[1].getCell('A2').value,'保持不变');
    assert.equal(wb.worksheets[2].getCell('AA6').value,'001/ABC');
    assert.equal(wb.worksheets[2].rowCount,6);
  }
  assert.deepEqual(await fs.readFile(a),before);
});
test('日志保留 500 次以外的匹配，自动标记单列，清空记录后重置',async()=>{
  const {lib,dir,create,run}=await setup();
  const a=await create('东');
  await lib.add([a]);
  lib.applyMode(true);
  assert.equal((await run('copy')).ok,false);
  const marks=await run('copy',true);
  assert.equal(marks.cells,3,marks.message);
  for(let i=0;i<505;i++) lib.scan('00035');
  lib.scan('未匹配');
  const log=path.join(dir,'日志.xlsx');
  const result=await run('log',false,log);
  assert.equal(result.ok,true,result.message);
  const [sheet,list]=(await read(log)).worksheets;
  assert.equal(sheet.rowCount,506);
  assert.equal(sheet.getCell('A506').value,505);
  assert.equal(sheet.getCell('C506').value,'00035');
  assert.equal(sheet.getCell('D506').value,'重复匹配');
  assert.equal(list.getCell('B2').value,'匹配录入');
  assert.equal(list.getCell('G2').value,'第三种');
  assert.equal(list.getCell('B3').value,'重复码标记');
  assert.equal((await run('log',false,a)).ok,false);
  await lib.handle({action:'clear'});
  assert.equal((await run('log',false,path.join(dir,'历史.xlsx'))).ok,true);
  await lib.handle({action:'resetProgress'});
  assert.equal((await run('log',false,path.join(dir,'空.xlsx'))).ok,false);
});
test('原表写回先备份，多次导出仅追加新 SN，同一会话重新导入不重写',async()=>{
  const {lib,create,run}=await setup();
  const a=await create('西');
  const before=await fs.readFile(a);
  await lib.add([a]);
  lib.scan('003');
  const first=await run('original');
  assert.equal(first.cells,1,first.message);
  const folder=path.dirname(a);
  const backup=(await fs.readdir(folder)).find(f=>f.includes('追加前'));
  assert.deepEqual(await fs.readFile(path.join(folder,backup)),before);
  const after=await fs.readFile(a);
  await lib.add([a]);
  lib.scan('003');
  assert.equal((await run('original')).cells,0);
  assert.deepEqual(await fs.readFile(a),after);
  lib.scan('001/abc');
  const extra=await run('original');
  assert.equal(extra.cells,3,extra.message);
  const s=(await read(a)).worksheets[2];
  assert.equal(s.getCell('AA6').value,'003');
  assert.equal(s.getCell('AA7').value,'001/ABC');
  assert.equal(s.rowCount,7);
});
test('被保护、已变更或占用的文件不覆盖，单独报告失败',async()=>{
  const {lib,create,run}=await setup();
  const a=await create('改'),b=await create('保护',true),c=await create('开'),d=await create('正常');
  await lib.add([a,b,c,d]);
  await fs.appendFile(a,'change');
  await fs.writeFile(path.join(path.dirname(c),'~$入库表.xlsx'),'');
  const before=await Promise.all([a,b,c].map(f=>fs.readFile(f)));
  lib.scan('001/ABC');
  const result=await run('original');
  assert.equal(result.ok,false);
  assert.equal(result.files,1,result.message);
  assert.match(result.message,/发生变化/);
  assert.match(result.message,/已保护/);
  assert.match(result.message,/关闭/);
  for (const [i,file] of [a,b,c].entries()) {
    assert.deepEqual(await fs.readFile(file),before[i]);
    assert.ok((await fs.readdir(path.dirname(file))).every(f=>!f.endsWith('.tmp')&&!f.includes('追加前')));
  }
});
