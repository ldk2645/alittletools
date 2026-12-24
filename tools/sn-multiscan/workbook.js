'use strict';
const {parentPort, workerData, Worker}=require('node:worker_threads');
const fs=require('node:fs'), path=require('node:path');
const clean=s=>String(s??'').replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/[\u200b\ufeff]/g,'').trim();
const key=s=>clean(s).toUpperCase();
const header=s=>/^(?:唯一码|唯一编码|(?:商品|产品|设备|机身|手机|机器)?(?:SN(?:码|号|串码|序列号|编码)?|序列号|串码)|序列号SN|串码SN|SERIAL(?:NUMBER|NO\.?)?)$/.test(key(s).replace(/[\s_()（）/:-]/g,''));
function value(cell) {
 if(cell.isMerged && cell.master!==cell)return '';
 let v=cell.value;
 if(v && typeof v==='object' && ('formula' in v || 'sharedFormula' in v))v=v.result??undefined;
 if(typeof v==='number'){
  if(!Number.isSafeInteger(v)||Math.abs(v)>=1e15)return null;
  const fmt=(cell.numFmt||'').split(';')[0];
  return /^0{2,255}$/.test(fmt)?String(v).padStart(fmt.length,'0'):String(v);
 }
 if(v===null)return '';
 if(typeof v==='string')return clean(v);
 if(v?.richText)return clean(v.richText.map(x=>x.text).join(''));
 if(v?.text!=null)return clean(v.text);
 return null;
}
async function parse(file){
 const name=path.basename(file);
 if(!/\.xls[xm]$/i.test(name))throw Error('请使用 .xlsx 或 .xlsm 文件');
 if(name.startsWith('~$'))throw Error('已跳过 Excel 临时文件');
 const Excel=require('./vendor/exceljs.min.js');
 const book=new Excel.Workbook();
 try { await book.xlsx.load(fs.readFileSync(file)); }
 catch(e){throw Error(e.code==='EACCES'||e.code==='EPERM'?'无读取权限，请复制到本地后重试':'读取失败，请检查文件是否加密、损坏或被占用');}
 const codes=new Map(), sheets=[], ignored=[];
 let rows=0, skipped=0;
 for(const sheet of book.worksheets){
  let cols=[], begin=0;
  sheet.eachRow((row,n)=>{
   if(!cols.length){
    row.eachCell((cell,c)=>{if(header(value(cell)))cols.push([c,value(cell)]);});
    if(cols.length){sheets.push(sheet.name+' · '+cols.map(x=>x[1]).join('、'));begin=n;}
    return;
   }
   for(const [c,title] of cols){
    const cell=row.getCell(c), v=value(cell);
    if(v===null || v.length>512 || /[\x00-\x1f]/.test(v)){skipped++;continue;}
    if(!v || key(v)===key(title))continue;
    rows++;
    if(!codes.has(key(v)))codes.set(key(v),sheet.name+'!'+cell.address);
   }
  });
  if(!begin&&sheet.actualRowCount)ignored.push(sheet.name);
 }
 if(!codes.size)throw Error(skipped?'没有可安全读取的 SN，请把长数字存为文本':'找不到有效的唯一码、SN 或序列号列');
 return {file,name,rows,skipped,ignored,sheets,codes};
}
async function exportRecords({file,records}){
 const Excel=require('./vendor/exceljs.min.js'), w=new Excel.Workbook();
 const sheet=w.addWorksheet('扫码明细',{views:[{state:'frozen',ySplit:1}]});
 sheet.columns=['序号','扫码时间','输入设备','SN 码','核验结果','首次扫码序号','表格来源（首个匹配）','播报请求'].map((header,i)=>({header,width:[10,28,16,36,16,18,62,18][i]}));
 sheet.getColumn(4).numFmt='@';
 sheet.getRow(1).height=26;
 sheet.getRow(1).eachCell(cell=>{
  cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF206D45'}};
  cell.font={bold:true,color:{argb:'FFFFFFFF'}};
  cell.alignment={vertical:'middle'};
 });
 for(const r of records)sheet.addRow([r.id,r.time,r.device,r.code,r.label,r.first,r.source,r.voice||'静音']);
 sheet.autoFilter='A1:H1';
 fs.writeFileSync(file,Buffer.from(await w.xlsx.writeBuffer()),{flag:'wx'});
 return records.length;
}
function run(data){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(__filename,{workerData:data});
  worker.once('message',m=>m.error?reject(Error(m.error)):resolve(m.result));
  worker.once('error',reject);
  worker.once('exit',()=>reject(Error('工作线程已退出，请检查文件大小及内存')));
 });
}
async function loadFiles(paths,progress=()=>{}){
 const results=new Array(paths.length);
 let next=0,completed=0;
 async function lane(){
  while(next<paths.length){
   const i=next++, file=paths[i];
   try{results[i]=await run({file});}
   catch(e){results[i]={name:path.basename(file),error:e.message};}
   progress(++completed,paths.length);
  }
 }
 await Promise.all(Array.from({length:Math.min(4,paths.length)},lane));
 return results;
}
if(parentPort){
 (workerData.records?exportRecords(workerData):parse(workerData.file))
  .then(result=>parentPort.postMessage({result}),e=>parentPort.postMessage({error:e.message}));
}
module.exports={key,clean,loadFiles,run,parse};
