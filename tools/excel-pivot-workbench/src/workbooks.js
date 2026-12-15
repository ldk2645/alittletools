import { date1904, dateStats } from './dates.js';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';

export const LIMITS = { fileBytes: 20 * 1024 * 1024, totalBytes: 60 * 1024 * 1024, rows: 100000, columns: 100, cells: 2000000 };
export function fail(message, status = 400) { return Object.assign(new Error(message), { status }); }

async function normalizeCdata(buffer) {
  // Certain ERP exports put inline string text inside CDATA. Normalize it in
  // memory because ExcelJS's string parser does not retain those text events.
  const zip = await JSZip.loadAsync(buffer); let changed = false;
  for (const name of Object.keys(zip.files).filter(n => /^xl\/(worksheets\/[^/]+|sharedStrings)\.xml$/.test(n))) {
    const xml = await zip.file(name).async('string');
    if (!xml.includes('<![CDATA[')) continue;
    const normalized = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    zip.file(name, normalized); changed = true;
  }
  return changed ? zip.generateAsync({ type: 'nodebuffer' }) : buffer;
}

function checkZip(buffer) {
  // Check declared expanded size before passing an untrusted workbook to ExcelJS.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw fail('文件不是有效的 .xlsx 工作簿，请用 Excel 另存为 .xlsx 后重试。');
  const count = buffer.readUInt16LE(end + 10);
  let pos = buffer.readUInt32LE(end + 16), size = 0;
  if (count === 65535 || count > 20000) throw fail('工作簿包含过多内部文件，请拆分后上传。');
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) throw fail('工作簿压缩结构损坏。');
    const nameLength = buffer.readUInt16LE(pos + 28), extraLength = buffer.readUInt16LE(pos + 30), commentLength = buffer.readUInt16LE(pos + 32);
    let expanded = buffer.readUInt32LE(pos + 24);
    if (expanded === 0xFFFFFFFF) {
      // Some Excel exporters use ZIP64 size fields even for small workbooks.
      const extraEnd = pos + 46 + nameLength + extraLength; let found = false;
      if (extraEnd > buffer.length) throw fail('工作簿压缩结构损坏。');
      for (let offset = pos + 46 + nameLength; offset + 4 <= extraEnd;) {
        const tag = buffer.readUInt16LE(offset), length = buffer.readUInt16LE(offset + 2);
        if (offset + 4 + length > extraEnd) throw fail('工作簿压缩结构损坏。');
        if (tag === 1 && length >= 8) {
          const value = buffer.readBigUInt64LE(offset + 4);
          if (value > 100n * 1024n * 1024n) throw fail('工作簿解压后超过 100 MB，请减少图片或拆分数据。');
          expanded = Number(value); found = true; break;
        }
        offset += 4 + length;
      }
      if (!found) throw fail('工作簿 ZIP64 大小字段缺失。');
    }
    size += expanded;
    if (size > 100 * 1024 * 1024) throw fail('工作簿解压后超过 100 MB，请减少图片或拆分数据。');
    pos += 46 + nameLength + extraLength + commentLength;
  }
}

function cellValue(cell) {
  const v = cell.value;
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().replace('T', ' ').slice(0, 19);
  if (typeof v !== 'object') return typeof v === 'string' ? v.trim() : v;
  if ('formula' in v || 'sharedFormula' in v) return v.result ?? '';
  if (v.richText) return v.richText.map(t => t.text).join('').trim();
  if (v.text != null) return String(v.text).trim();
  if (v.error) return v.error;
  return cell.text || '';
}

export function headersAt(matrix, headerRow) {
  const raw = matrix[headerRow - 1] || [];
  const used = new Set(['来源文件', '来源工作表', '原始行号']);
  return raw.map((v, i) => {
    let name = String(v ?? '').trim() || `未命名列${i + 1}`;
    const base = name; let n = 2;
    while (used.has(name)) name = `${base} (${n++})`;
    used.add(name); return name;
  });
}

export async function parseFiles(inputs) {
  if (!inputs.length) throw fail('请选择至少一个 .xlsx 文件。');
  if (inputs.reduce((n, f) => n + f.buffer.length, 0) > LIMITS.totalBytes) throw fail('本次文件合计超过 60 MB，请分批上传。');
  const files = []; let cellCount = 0, rowCount = 0;
  const hash = createHash('sha256');
  for (const [fi, input] of inputs.entries()) {
    if (!/\.xlsx$/i.test(input.name)) throw fail(`「${input.name}」不受支持。目前支持 .xlsx，请先转换旧版 .xls。`);
    if (input.buffer.length > LIMITS.fileBytes) throw fail('单个文件不能超过 20 MB。');
    checkZip(input.buffer);
    hash.update(input.name).update(input.buffer);
    const workbook = new ExcelJS.Workbook();
    try { await workbook.xlsx.load(await normalizeCdata(input.buffer)); }
    catch { throw fail(`无法读取「${input.name}」，请确认文件未损坏、未加密。`); }
    const file = { id: `f${fi}`, name: input.name, fingerprint: createHash('sha256').update(input.name).update(input.buffer).digest('hex'), sheets: [] };
    for (const [si, sheet] of workbook.worksheets.entries()) {
      if (sheet.actualColumnCount > LIMITS.columns || sheet.columnCount > LIMITS.columns || sheet.rowCount > LIMITS.rows + 20) throw fail(`「${sheet.name}」超过 100 列或 10 万行，请拆分。`);
      const matrix = [];
      sheet.eachRow((row, rn) => {
        const values = [];
        row.eachCell({ includeEmpty: true }, (cell, cn) => { values[cn - 1] = cellValue(cell); });
        matrix[rn - 1] = Array.from({ length: sheet.columnCount }, (_, i) => values[i] ?? '');
        cellCount += sheet.columnCount; rowCount++;
        if (cellCount > LIMITS.cells || rowCount > LIMITS.rows + 200) throw fail('本次数据超过 10 万行或 200 万个单元格，请分批处理。');
      });
      let headerRow = 1, best = -Infinity;
      for (let i = 0; i < Math.min(matrix.length, 20); i++) {
        const vals = (matrix[i] || []).map(String).filter(Boolean);
        const known = vals.filter(v => /^(商品名称|颜色及规格|数量|内部订单号|店铺名称|状态)$/.test(v)).length;
        const score = known * 100 + vals.filter(v => !/^[-\d.]+$/.test(v)).length;
        if (score > best) { best = score; headerRow = i + 1; }
      }
      const headers = headersAt(matrix, headerRow);
      const hasPivot = headers.some(v => /^(求和项|计数项|平均值项|总计|行标签|列标签)/.test(v)) || sheet.pivotTables?.length > 0;
      const detail = headers.includes('内部订单号') || (headers.includes('商品名称') && headers.includes('数量'));
      const usable = matrix.slice(headerRow).filter(r => r?.some(v => v !== '' && v != null)).length;
      file.sheets.push({ id: `s${si}`, name: sheet.name, matrix, date1904: !!workbook.properties.date1904, headerRow, headers, rowCount: usable,
        kind: hasPivot ? 'pivot' : detail ? 'detail' : 'table', hidden: sheet.state !== 'visible', score: (hasPivot ? -1000 : detail ? 1000 : 0) + usable });
    }
    files.push(file);
  }
  return { files, fingerprint: hash.digest('hex') };
}

export function catalog(dataset) {
  return { id: dataset.id, fingerprint: dataset.fingerprint,
    files: dataset.files.map(f => ({ id: f.id, name: f.name, fingerprint: f.fingerprint, sheets: f.sheets.map(({ matrix, score, ...s }) => s) })),
    selections: dataset.files.map(f => {
      const best = [...f.sheets].filter(s => s.rowCount && !s.hidden).sort((a, b) => b.score - a.score)[0];
      return best ? { fileId: f.id, sheetId: best.id, headerRow: best.headerRow } : null;
    }).filter(Boolean) };
}

export function selectRows(dataset, selections) {
  if (!Array.isArray(selections) || !selections.length) throw fail('至少选择一张工作表。');
  const records = [], headers = new Set(); const seen = new Set(); const warnings = [];
  for (const sel of selections) {
    const file = dataset.files.find(f => f.id === sel.fileId);
    const sheet = file?.sheets.find(s => s.id === sel.sheetId);
    if (!sheet) throw fail('选中的工作表不存在，请重新上传。');
    const unique = `${file.id}/${sheet.id}`;
    if (seen.has(unique)) throw fail('同一工作表不能重复选择。');
    seen.add(unique);
    const hr = Number(sel.headerRow);
    if (!Number.isInteger(hr) || hr < 1 || hr > 20 || hr > sheet.matrix.length) throw fail('表头行应在第 1 至 20 行之间。');
    const fields = headersAt(sheet.matrix, hr);
    fields.forEach(h => headers.add(h));
    if (sheet.kind === 'pivot') warnings.push(`「${file.name} / ${sheet.name}」看起来是汇总表。请优先选择明细表，避免重复统计。`);
    for (let i = hr; i < sheet.matrix.length; i++) {
      const row = sheet.matrix[i];
      if (!row?.some(v => v !== '' && v != null)) continue;
      const record = Object.create(null);
      fields.forEach((field, j) => { record[field] = row[j] ?? ''; });
      record['来源文件'] = file.name.replace(/\.xlsx$/i, '');
      record['来源工作表'] = sheet.name;
      record['原始行号'] = i + 1;
      if (sheet.date1904) record[date1904] = true;
      records.push(record);
    }
  }
  ['来源文件', '来源工作表', '原始行号'].forEach(h => headers.add(h));
  return { records, headers: [...headers], warnings };
}

export function toNumber(v) {
  if (v === '' || v == null || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const text = String(v).trim().replace(/[,，￥¥\s]/g, '');
  if (!text) return null;
  const percent = text.endsWith('%');
  const number = Number(percent ? text.slice(0, -1) : text);
  return Number.isFinite(number) ? number / (percent ? 100 : 1) : null;
}

export function schema(data) {
  return { headers: data.headers.map(name => {
    const values = data.records.map(r => r[name]).filter(v => v !== '' && v != null);
    const isId = /订单|编码|单号|条码|电话|手机|原始行号/.test(name);
    const numeric = !isId && values.length > 0 && values.every(v => toNumber(v) !== null);
    const dates = dateStats(data.records, name);
    return { name, numeric, ...(dates && { dates }), examples: [...new Set(values.map(String))].slice(0, 3), empty: data.records.length - values.length };
  }), recordCount: data.records.length, warnings: data.warnings, preview: data.records.slice(0, 8) };
}
