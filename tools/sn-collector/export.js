'use strict';
const ExcelJS=require('./vendor/exceljs.min.js');
const {DatabaseSync}=require('node:sqlite');
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');

async function writeBook({file,last,batch,destination}) {
  if(path.extname(destination).toLowerCase()!=='.xlsx') throw Error('请使用 .xlsx 扩展名。');
  if(fs.existsSync(destination)) throw Error('文件已存在，请换一个文件名。');
  const db=new DatabaseSync(file,{readOnly:true});
  const book=new ExcelJS.Workbook();
  let count=0, longest=30;
  try {
    const rows=db.prepare('SELECT sn, stamp, batch, ROW_NUMBER() OVER(PARTITION BY batch,sn ORDER BY id) AS occurrence '+
      'FROM scans WHERE id<=? '+(batch?'AND batch=? ':'')+'ORDER BY id').iterate(...(batch?[last,batch]:[last]));
    const sheet=book.addWorksheet('SN 录入明细',{views:[{state:'frozen',ySplit:1,showGridLines:false}],
      pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:1'}});
    sheet.columns=[
      {header:'序号',width:11},{header:'SN 码',width:32},{header:'录入日期时间',width:32},
      {header:'批次',width:15},{header:'批内录入次数',width:19}
    ];
    const head=sheet.getRow(1);
    head.height=27;
    head.eachCell(cell=>{
      cell.font={name:'Microsoft YaHei',size:10,bold:true,color:{argb:'FFFFFFFF'}};
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF185C37'}};
      cell.alignment={vertical:'middle',horizontal:'left',indent:1};
    });
    const font={name:'Microsoft YaHei',size:10,color:{argb:'FF192F3A'}};
    const alt={type:'pattern',pattern:'solid',fgColor:{argb:'FFF0F7F3'}};
    for(const {sn,stamp,batch:id,occurrence} of rows) {
      if(count>=1048575) throw Error('超过 Excel 单表行数限制，请分批导出。');
      // Excel serial values carry no timezone. Treat the stored local fields as UTC when converting.
      const date=new Date(stamp.replace(' ','T')+'Z');
      const row=sheet.addRow([++count,sn,date,id,occurrence]);
      longest=Math.max(longest,sn.length);
      row.height=22*Math.ceil(sn.length/62);
      row.eachCell((cell,col)=>{
        cell.font=font;
        if(!(count%2)) cell.fill=alt;
        cell.alignment={vertical:'middle',horizontal:col===2?'left':'center',wrapText:col===2,indent:col===2?1:0};
      });
      row.getCell(2).numFmt='@';
      row.getCell(2).font={name:'Consolas',size:11};
      row.getCell(3).numFmt='yyyy-mm-dd hh:mm:ss.000';
      row.getCell(4).numFmt='"#"000';
      if(occurrence>1) row.getCell(5).font={...font,bold:true,color:{argb:'FF995400'}};
    }
    if(!count) throw Error('没有可导出的记录。');
    sheet.getColumn(2).width=Math.min(70,longest+6);
    sheet.autoFilter='A1:E'+(count+1);
  } finally { db.close(); }

  const content=await book.xlsx.writeBuffer();
  const tmp=path.join(path.dirname(destination),'.sn-'+randomUUID()+'.tmp');
  try {
    fs.writeFileSync(tmp,content,{flag:'wx',flush:true});
    fs.copyFileSync(tmp,destination,fs.constants.COPYFILE_EXCL);
  } finally { try { fs.unlinkSync(tmp); } catch {} }
  return count;
}
if(parentPort) writeBook(workerData).then(count=>parentPort.postMessage({type:'exported',count,destination:workerData.destination}))
  .catch(e=>parentPort.postMessage({type:'exported',message:
    e.code==='EEXIST'?'文件已存在，请换一个文件名。':e.code?'写入失败，请检查保存目录权限和磁盘空间。':e.message}));
module.exports={writeBook};
