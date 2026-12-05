import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import { checkZip, normalizeCdata, fail } from './workbook-zip.js';
const aliases = JSON.parse(readFileSync(new URL('../config/column-aliases.json', import.meta.url)));
export const fields = Object.keys(aliases);
export function mappingFor(names) {
  return Object.fromEntries(fields.map(k => [k, names.findIndex(v => aliases[k].includes(v.trim()))]));
}
const orderFields = fields.filter(field => field !== 'exceptionType');
function value(cell) {
  const v = cell.value;
  if (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v)) return v.result;
  return typeof v === 'object' ? cell.text : v;
}
export function columns(sheet, header) {
  if (!Number.isInteger(header) || header < 1 || header > Math.min(100, sheet.rowCount)) throw fail('请选择有效的表头行（前 100 行）。');
  return Array.from({length: sheet.columnCount}, (_,i) => sheet.getRow(header).getCell(i+1).text.trim());
}
export async function openWorkbook(bytes) {
  if (bytes.length > 20*1024*1024) throw fail('文件超过 20 MB。');
  checkZip(bytes);
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(await normalizeCdata(bytes)); } catch { throw fail('工作簿损坏或已加密。'); }
  if (!wb.worksheets.length || wb.worksheets.length > 30) throw fail('支持 1 至 30 张工作表。');
  let cells = 0;
  for (const s of wb.worksheets) {
    cells += s.rowCount * s.columnCount;
    if (s.rowCount > 100001 || s.columnCount > 150 || cells > 2000000) throw fail('工作簿超过 10 万行、150 列或 200 万单元格限制。');
  }
  return wb;
}
export function describe(sheet) {
  let header = 1, best = -1;
  for (let h=1; h<=Math.min(30,sheet.rowCount); h++) {
    const score = Object.values(mappingFor(columns(sheet,h))).filter(x=>x>=0).length;
    if (score>best) { best=score; header=h; }
  }
  const names = sheet.rowCount ? columns(sheet,header) : [];
  return { name:sheet.name, header, names, mapping:mappingFor(names), score:best, rows:sheet.rowCount };
}
export function mappedRows(sheet,header,mapping) {
  const names=columns(sheet,header);
  if (fields.some(k=>!Number.isInteger(mapping?.[k]) || mapping[k]<0 || mapping[k]>=names.length) || new Set(fields.map(k=>mapping[k])).size!==fields.length) throw fail('请将异常类型、标签、商品编码、商品名称、线上订单号和平台分别映射到不同列。');
  const rows=[], warnings=[];
  let raw=0, lockedRows=0;
  sheet.eachRow((row,n)=>{
    if (n<=header) return;
    raw++;
    const exception = value(row.getCell(mapping.exceptionType + 1));
    const types = String(exception ?? '').split(/[,，、;；|｜\r\n]/u);
    if (types.some(type => type.trim() === '线上锁定')) {
      lockedRows++;
      return;
    }
    const out={line:n}; let invalid=false;
    for (const k of orderFields) {
      const cell=row.getCell(mapping[k]+1), v=value(cell);
      let text=String(v??'').trim();
      if (k==='productCode' || k==='orderId') {
        if (typeof v==='number') {
          if (!Number.isSafeInteger(v) || Math.abs(v)>=1e15 || v<0) { warnings.push('第 '+n+' 行标识为可能失真的数值，已跳过，请用文本源核对。'); invalid=true; }
          if (/^0+$/.test(cell.numFmt||'')) text=text.padStart(cell.numFmt.length,'0');
        }
        if (!text || /[\r\n]/.test(text) || cell.type===ExcelJS.ValueType.Error || typeof v==='object') { warnings.push('第 '+n+' 行标识缺失或异常，已跳过。'); invalid=true; }
      }
      out[k]=text;
    }
    if (!invalid) rows.push(out);
  });
  return {rows,raw,lockedRows,warnings};
}
