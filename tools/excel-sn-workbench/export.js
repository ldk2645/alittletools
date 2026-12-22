'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFile} = require('node:child_process');
const Excel = require('./vendor/exceljs.min.js');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const pad = n => String(n).padStart(2,'0');
function localTime(d) {
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+
    [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':');
}

function table(wb,name,headers,widths) {
  const sheet = wb.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
  sheet.columns = widths.map(width=>({width}));
  const header = sheet.addRow(headers);
  header.height = 26;
  header.eachCell(c=>{
    c.font={bold:true,color:{argb:'FFFFFFFF'}};
    c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF217346'}};
    c.alignment={vertical:'middle',horizontal:'center'};
  });
  return {
    add(values) {
      if (sheet.rowCount>=1048576) throw Error(name+'超过 Excel 行数上限，请分批导出。');
      if (values.some(v=>typeof v==='string' && v.length>32767))
        throw Error(name+'有单元格超过 Excel 长度限制，请分批导出。');
      sheet.addRow(values);
    },
    finish() {
      sheet.autoFilter = {from:{row:1,column:1},to:{row:sheet.rowCount,column:headers.length}};
    }
  };
}

// Only combine blank duplicate rows with a product when the association is unambiguous.
function productGroups(product) {
  const variants = [...product.variants.values()];
  const known = variants.filter(v=>Object.keys(v.info).length);
  return known.length === 1 && variants.length > 1
    ? [{info:known[0].info,rows:variants.flatMap(v=>v.rows).sort((a,b)=>a-b)}] : variants;
}

async function saveLog(lib,file) {
  if (!lib.events.length && !lib.progress().done) throw Error('暂无已录入记录。');
  if (!file || !/\.xlsx$/i.test(file)) throw Error('请另存为 .xlsx 文件。');
  const wb = new Excel.Workbook();
  const events = table(wb,'已录入日志',['序号','匹配时间','SN','结果','文件名','工作表','原表行号','来源路径'],
    [10,24,30,16,32,22,22,52]);
  lib.events.forEach(({code,hits,duplicate,time},i)=>{
    for (const hit of hits) events.add([i+1,localTime(time),code,duplicate?'重复匹配':'首次匹配',
      hit.name,hit.sheet,hit.rows.join('、'),hit.file]);
  });
  events.finish();
  const list = table(wb,'已录入清单',['SN','录入方式','文件名','工作表','原表行号','商品名称','产品型号','类别','品牌','规格','质检备注','成交企业','来源路径'],
    [30,18,32,22,22,26,30,15,17,22,38,28,52]);
  for (const k of [...lib.entered,...lib.marked]) {
    for (const {book,file:source,sheet,product} of lib.catalog.get(k).sources) {
      for (const {info,rows} of productGroups(product)) {
        list.add([product.code,lib.entered.has(k)?'匹配录入':'重复码标记',book.name,sheet,rows.join('、'),
          info.name,info.model,info.category,info.brand,info.spec,info.note,info.company,source]);
      }
    }
  }
  list.finish();
  const bytes = await wb.xlsx.writeBuffer();
  const handle = await fs.open(file,'wx');
  try { await handle.writeFile(bytes); await handle.sync(); }
  catch(e) { await handle.close(); await fs.unlink(file).catch(()=>{}); throw e; }
  finally { await handle.close(); }
  return {ok:true,message:'已导出 '+lib.events.length+' 次成功匹配和当前 '+lib.progress().done+' 个已录入 SN。\n'+file};
}

// Keep the native writer separate so ExcelJS never re-serializes an imported package.
function writeBook(job) {
  return new Promise((resolve,reject)=>{
    const exe = path.join(__dirname,'AppendSN.exe');
    const child = execFile(require('node:fs').existsSync(exe) ? exe : path.join(__dirname,'build','AppendSN.exe'),[],{windowsHide:true,encoding:'utf8'},
      (error,output)=>{
        if (error) return reject(Error('写入组件启动失败，请重新启动工作台。'));
        try {
          const result = JSON.parse(output.replace(/^\uFEFF/,''));
          if (result.error) reject(Error(result.error));
          else resolve(result);
        } catch { reject(Error('未能确认写入结果，请先检查原表。')); }
      });
    child.stdin.on('error',()=>{}); // execFile reports a failed child through its callback.
    child.stdin.end(JSON.stringify(job));
  });
}

function plan(book,keys,previous) {
  const sheets = [];
  let count=0,matched=false;
  for (const sheet of book.sheets) {
    const columns = new Map();
    for (const k of keys) {
      const product = sheet.products.get(k);
      if (!product) continue;
      matched=true;
      if (previous.has(k)) continue;
      for (const [col,value] of product.columns) {
        if (!columns.has(col)) columns.set(col,[]);
        columns.get(col).push(value);
        count++;
      }
    }
    if (columns.size) sheets.push({name:sheet.name,columns:[...columns].map(([col,values])=>({col,values}))});
  }
  return {sheets,count,matched};
}

async function append(lib,{mode,destination,includeMarked}) {
  const originals = mode==='original';
  const keys = includeMarked ? [...lib.entered,...lib.marked] : [...lib.entered];
  if (!keys.length) throw Error('没有可追加的 SN，请检查录入方式。');
  let folder, files=0, cells=0, sheets=0, skipped=0;
  const errors=[], details=[], names=new Set();
  if (!originals) {
    folder = await fs.mkdtemp(path.join(destination,'已追加SN_'+localTime(new Date()).replace(/\D/g,'')+'_'));
  }
  for (const [file,book] of lib.books) {
    const id = file.toLowerCase(), last = lib.written.get(id);
    const previous = last?.hash===book.hash ? last.keys : new Set();
    const job = plan(book,keys,previous);
    if (!job.matched) continue;
    if (!job.count && originals) { skipped++; continue; }
    let output='';
    if (!originals) {
      const {name,ext}=path.parse(file);
      let base=book.name, n=2;
      while (names.has(base.toLowerCase())) base=name+' ('+(n++)+')'+ext;
      names.add(base.toLowerCase());
      output=path.join(folder,base);
    }
    try {
      const result = await writeBook({file,output,hash:book.hash,sheets:job.sheets});
      if (originals) {
        book.hash=result.hash;
        for (const k of keys) if (book.keys.has(k)) previous.add(k);
        lib.written.set(id,{hash:book.hash,keys:previous});
        details.push(book.name+' · 备份在 '+result.backup);
      } else details.push(path.basename(output)+' · 追加 '+job.count+' 条');
      files++; sheets+=job.sheets.length; cells+=job.count;
    } catch(e) { errors.push(file+' · '+e.message); }
  }
  if (folder && !files) await fs.rmdir(folder).catch(()=>{});
  const lines = [files ? (originals?'已写回 ':'已另存 ')+files+' 个文件，向 '+sheets+' 个工作表追加 '+cells+' 条 SN。' :
    skipped?'所选 SN 已写回，无需重复追加。':'没有文件写入成功。'];
  if (files && folder) lines.push(folder);
  if (errors.length) lines.push('以下文件未完成',...errors);
  lines.push(...details);
  return {ok:!errors.length,files,cells,sheets,message:lines.join('\n')};
}

async function exportData(lib,msg) {
  try {
    if (!['log','copy','original'].includes(msg.mode)) throw Error('未知导出方式');
    const result = msg.mode==='log' ? await saveLog(lib,msg.destination) : await append(lib,msg);
    return {type:'exported',...result};
  } catch(e) {
    const message = {EEXIST:'文件已存在，请换一个新文件名。',EACCES:'没有写入权限，请选择其他目录。',
      EPERM:'文件被占用或无权写入，请关闭 Excel 后重试。',ENOSPC:'磁盘空间不足。'}[e.code] || e.message;
    return {type:'exported',ok:false,message};
  }
}
module.exports = {digest,exportData,productGroups};
