'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const Excel = require('./vendor/exceljs.min.js');
const {digest, exportData, productGroups} = require('./export.js');

function ascii(s) {
  return String(s ?? '').replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 65248))
    .replace(/[\u200B\uFEFF]/g, '').trim();
}
const keyOf = s => ascii(s).toUpperCase();
const header = s => /^(?:(?:产品|设备|商品|机器|机身|手机)?(?:SN(?:码|号|编码|串码|序列号)?|串码|序列号)|序列号SN|串码SN|SERIAL(?:NUMBER|NO\.?)?)$/.test(keyOf(s).replace(/[\s/／_()（）:：-]/g, ''));

function valueOf(cell) {
  if (cell.isMerged && cell.master !== cell) return '';
  let v = cell.value;
  if (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v)) v = v.result;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v) || Math.abs(v) >= 1e15) return null;
    const fmt = (cell.numFmt || '').split(';')[0];
    return /^0{2,255}$/.test(fmt) ? String(v).padStart(fmt.length,'0') : String(v);
  }
  if (typeof v === 'string') return ascii(v);
  if (v?.richText) return ascii(v.richText.map(x => x.text).join(''));
  if (v?.text != null) return ascii(v.text);
  return v === null ? '' : null;
}

const fieldNames = {
  category: ['类别','品类','分类','产品类别','商品类别','商品分类','商品品类','类目'],
  brand: ['品牌','商品品牌','产品品牌'],
  name: ['商品名称','产品名称','商品名','品名','货品名称','商品','商品信息','产品','商品简称'],
  model: ['产品型号','商品型号','型号','机型','规格型号','设备型号','型号规格'],
  spec: ['规格','商品规格','产品规格','规格名称','SKU','SKU名称','颜色容量'],
  note: ['质检备注','质检信息','检测备注','质检结果','备注','商品备注'],
  company: ['成交企业','成交单位','所属企业','企业名称']
};
function productColumns(row) {
  const fields = {};
  row.eachCell((cell,c) => {
    const label = keyOf(valueOf(cell)).replace(/\s/g,'');
    for (const [key,names] of Object.entries(fieldNames)) {
      if (names.includes(label)) fields[key] = c;
    }
  });
  return fields;
}
function readProduct(row, fields) {
  const info = {};
  for (const [key,c] of Object.entries(fields)) {
    const cell = row.getCell(c).master;
    const text = cell.type === Excel.ValueType.Error ? '' : cell.text.trim();
    if (text) info[key] = text;
  }
  return info;
}
function indexWorkbook(wb) {
  const sheets = [], ignored = [];
  let count = 0, skipped = 0;
  const keys = new Set();
  for (const ws of wb.worksheets) {
    const columns = new Set(), rows = new Map(), products = new Map();
    let first = 0, fields;
    ws.eachRow((row, n) => {
      if (!first) {
        row.eachCell((cell, c) => { if (header(valueOf(cell))) columns.add(c); });
        if (columns.size) { first = n; fields = productColumns(row); }
        return;
      }
      for (const c of columns) {
        const value = valueOf(row.getCell(c));
        if (value === null) { skipped++; continue; }
        if (!value) continue;
        if (header(value)) {
          const repeated = productColumns(row);
          if (Object.keys(repeated).length) fields = repeated;
          continue;
        }
        const k = keyOf(value);
        if (!rows.has(k)) rows.set(k, []);
        const hits = rows.get(k);
        if (hits.at(-1) !== n) {
          hits.push(n); count++;
          if (!products.has(k)) products.set(k,{code:value, variants:new Map(),columns:new Map()});
          const {variants} = products.get(k);
          const info = readProduct(row,fields), id = JSON.stringify(info);
          if (!variants.has(id)) variants.set(id,{info,rows:[]});
          variants.get(id).rows.push(n);
        }
        const targets = products.get(k).columns;
        if (!targets.has(c)) targets.set(c,value);
        keys.add(k);
      }
    });
    if (rows.size) sheets.push({name:ws.name, rows, products});
    else if (ws.actualRowCount) ignored.push(ws.name);
  }
  if (!count) throw new Error(skipped ? 'SN 值无法安全读取，请将串码保存为文本' : '未找到有效串码，请检查 SN 列标题和内容');
  return {sheets, keys, count, skipped, ignored};
}

async function loadBook(file) {
  if (!/\.xls[xm]$/i.test(file) || path.basename(file).startsWith('~$')) throw new Error('请选择 .xlsx 或 .xlsm 正式文件');
  let wb, bytes;
  try {
    wb = new Excel.Workbook();
    bytes = await fs.readFile(file);
    await wb.xlsx.load(bytes, {ignoreNodes:['drawing','picture','dataValidations','conditionalFormatting']});
  } catch {
    throw new Error('读取失败，请检查文件是否可访问、已加密或损坏');
  }
  return {...indexWorkbook(wb), hash:digest(bytes)};
}

class Library {
  events = [];
  written = new Map();
  books = new Map();
  entered = new Set();
  duplicates = new Set();
  marked = new Set();
  markDuplicates = false;
  catalog = new Map();
  serial = 0;
  progress() {
    return {total:this.catalog.size,done:this.entered.size+this.marked.size,marked:this.marked.size,
      manual:this.entered.size,duplicates:this.duplicates.size,markDuplicates:this.markDuplicates,
      scannedDuplicates:this.scannedDuplicates || 0};
  }
  applyMode(mark) {
    this.markDuplicates = !!mark && this.duplicates.size>0;
    this.marked.clear();
    if (this.markDuplicates) {
      for (const k of this.duplicates) if (!this.entered.has(k)) this.marked.add(k);
    }
    return this.progress();
  }
  status(errors = []) {
    const files = [];
    this.catalog.clear();
    this.duplicates.clear();
    for (const [file, b] of this.books) {
      for (const sheet of b.sheets) for (const [k,product] of sheet.products) {
        if (this.catalog.has(k) || sheet.rows.get(k).length>1) this.duplicates.add(k);
        if (!this.catalog.has(k)) this.catalog.set(k,{code:product.code,sources:[]});
        this.catalog.get(k).sources.push({book:b,file,sheet:sheet.name,product});
      }
      files.push({file, name:b.name, id:b.id, sheets:b.sheets.length, count:b.count,
        unique:b.keys.size, skipped:b.skipped, ignored:b.ignored});
    }
    for (const k of this.entered) if (!this.catalog.has(k)) this.entered.delete(k);
    const preview = [];
    this.scannedDuplicates = 0;
    for (const k of this.duplicates) {
      const {code,sources} = this.catalog.get(k);
      if (this.entered.has(k)) this.scannedDuplicates++;
      if (preview.length>=3) continue;
      let times = 0;
      const locations = [];
      for (const {book,sheet,product} of sources) {
        const rows = [...product.variants.values()].flatMap(v=>v.rows);
        times += rows.length;
        if (preview.length<3 && locations.length<3) locations.push(book.name+' / '+sheet+' · 第 '+rows.slice(0,5).join('、')+(rows.length>5?'…':'')+' 行');
      }
      preview.push({code,times,locations});
    }
    return {type:'library', files, ...this.applyMode(this.markDuplicates), preview, errors};
  }
  remaining({page=1, fileId=0, request=0, view='open'}={}) {
    const size = 50;
    const keys = fileId ? [...this.books.values()].find(b=>b.id===fileId)?.keys || [] : this.catalog.keys();
    const open = [];
    for (const k of keys) {
      const complete = this.entered.has(k) || this.marked.has(k);
      if (view==='duplicates' ? this.duplicates.has(k) : complete === (view==='done')) open.push(k);
    }
    const pages = Math.max(1, Math.ceil(open.length / size));
    page = Math.min(pages,Math.max(1,Math.trunc(page)||1));
    const items = open.slice((page-1)*size,page*size).map(k=>{
      const {code,sources} = this.catalog.get(k);
      const lines = [];
      for (const {book,file,sheet,product} of sources) {
        if (fileId && fileId!==book.id) continue;
        for (const {info,rows} of productGroups(product)) lines.push({file,name:book.name,sheet,rows,info});
      }
      lines.sort((a,b)=>Number(!!(b.info.model||b.info.name))-Number(!!(a.info.model||a.info.name)));
      return {code,lines,state:this.entered.has(k)?'scan':this.marked.has(k)?'mark':'open',duplicate:this.duplicates.has(k)};
    });
    return {type:'remaining',items,count:open.length,page,pages,request,view};
  }
  async add(paths) {
    const errors = [];
    for (const raw of paths) {
      const file = path.resolve(raw), name = path.basename(file);
      const old = [...this.books.keys()].find(p => p.toLowerCase() === file.toLowerCase());
      try {
        const book = await loadBook(file);
        if (old) this.books.delete(old);
        this.books.set(file, {...book, name, id:++this.serial});
      } catch(e) {
        errors.push(name + ' · ' + e.message + (old ? '（仍使用上次导入的数据）' : ''));
      }
    }
    const result = this.status(errors);
    result.choose = paths.length > errors.length && result.duplicates > 0;
    return result;
  }
  scan(raw) {
    const code = ascii(raw), k = keyOf(code), hits = [];
    if (!this.books.size || !k) return {type:'error', message: !k ? '请先输入串码' : '请先导入 Excel'};
    for (const [file,b] of this.books) {
      for (const sheet of b.sheets) {
        const rows = sheet.rows.get(k);
        if (rows) hits.push({file, name:b.name, sheet:sheet.name, rows});
      }
    }
    const duplicate = hits.length > 0 && (this.entered.has(k) || this.marked.has(k));
    if (hits.length && !this.entered.has(k) && this.duplicates.has(k)) this.scannedDuplicates++;
    if (hits.length) {
      this.events.push({code,hits,duplicate,time:new Date()});
      this.entered.add(k); this.marked.delete(k);
    }
    // Each hit represents one workbook and sheet, irrespective of matching row count.
    const labels = hits.map(h=>h.name.replace(/\.xls[xm]$/i,'')+'，'+h.sheet);
    const announcement = hits.length ? '已匹配，'+labels.join('；')+'。' : '';
    return {type:'result', code, hits, announcement, duplicate, ...this.progress()};
  }
  async handle(msg) {
    switch (msg.action) {
      case 'add': return this.add(msg.paths);
      case 'scan': return this.scan(msg.code);
      case 'remaining': return this.remaining(msg);
      case 'duplicateMode': return {type:'progress',...this.applyMode(msg.mark===true)};
      case 'export': return exportData(this,msg);
      case 'resetProgress': this.events=[]; this.entered.clear(); this.scannedDuplicates=0; return {type:'resetProgress',...this.applyMode(false)};
      case 'remove':
        for (const [p,b] of this.books) if (msg.id === b.id) this.books.delete(p);
        return this.status();
      case 'clear': this.books.clear(); return this.status();
      default: return this.status();
    }
  }
}

module.exports = { Library, keyOf, indexWorkbook };
if (require.main === module) {
  const rl = require('node:readline').createInterface({input:process.stdin, crlfDelay:Infinity});
  const library = new Library();
  if (process.argv[2] === '--self-test') {
    const handle = library.handle.bind(library);
    library.handle = async msg => {
      if (msg.action !== 'demo') return handle(msg);
      const paths = [];
      for (const name of ['入库清单 A.xlsx','复核表 B.xlsx']) {
        const wb = new Excel.Workbook();
        const sheet = wb.addWorksheet('入库明细');
        sheet.addRows([
          ['类别','品牌','产品型号','质检备注','SN','成交企业'],
          ['手机','示例品牌','S12','外观完好','01/ABC7','示例门店'],
          [null,null,null,null,'01/ABC7'],
          ['平板','星河','T8  8GB+256GB  雾蓝色','包装有轻微压痕','002336','北区门店']
        ]);
        if (!paths.length) sheet.addRow(['耳机','星河','Air 3 白色','全新未拆封','A00008','南区门店']);
        paths.push(path.join(msg.dir,name));
        await fs.writeFile(paths.at(-1), await wb.xlsx.writeBuffer(),{flag:'wx'});
      }
      return library.add(paths);
    };
  }
  (async () => {
    for await (const line of rl) {
      let answer;
      try { answer = await library.handle(JSON.parse(line.replace(/^\uFEFF/, ''))); }
      catch { answer = {type:'error', message:'处理失败，请检查文件或输入的串码'}; }
      process.stdout.write(JSON.stringify(answer) + '\n');
    }
  })();
}
