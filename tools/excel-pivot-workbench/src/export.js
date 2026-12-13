import ExcelJS from 'exceljs';
import { applyFilters } from './pivot.js';

const statuses = { registered: ['已登记', 'FF185C37', 'FFFFFFFF'], focus: ['重点关注', 'FFFFF1F2', 'FF9F1239'], review: ['待核对', 'FFFFFBEB', 'FF92400E'], done: ['已确认', 'FFECFDF5', 'FF065F46'] };
const modes = { sum: '求和', count: '记录数', distinct: '去重计数', avg: '平均值', min: '最小值', max: '最大值' };
function decorate(sheet, numericColumns = []) {
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: sheet.rowCount, column: sheet.columnCount } };
  sheet.getRow(1).height = 30;
  sheet.eachRow((row, n) => {
    row.height = 26;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: '微软雅黑', size: 11, color: { argb: n === 1 ? 'FFFFFFFF' : 'FF243247' }, bold: n === 1 };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: n === 1 ? 'FF217346' : n % 2 === 0 ? 'FFF3F7F3' : 'FFFFFFFF' } };
      if (n > 1 && numericColumns.includes(col)) { cell.numFmt = '#,##0.##;[Red]-#,##0.##'; cell.alignment.horizontal = 'right'; }
    });
  });
  sheet.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

export function displayWidth(value) {
  return Math.max(0, ...String(value ?? '').split('\n').map(line => [...line].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0)));
}
function fitColumns(sheet, maxWidth = 54) {
  sheet.columns.forEach((col, index) => {
    let width = 0;
    sheet.eachRow(row => { width = Math.max(width, displayWidth(row.getCell(index + 1).value)); });
    col.width = Math.max(12, Math.min(maxWidth, width + 3));
  });
}
function uniqueSheetName(wb, label) {
  const base = label.replace(/[\\/*?:\[\]]/g, '_').replace(/^'+|'+$/g, '').trim() || '文件';
  const tail = base.match(/_(透视结果|筛选后明细|统计口径)$/)?.[0] || '';
  const stem = tail ? base.slice(0, -tail.length) : base;
  const name = suffix => stem.slice(0, 31 - tail.length - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + tail + suffix;
  let result = name(''), i = 2;
  while (wb.worksheets.some(s => s.name.toLowerCase() === result.toLowerCase())) {
    result = name(` (${i++})`);
  }
  return result;
}
function appendSheets(wb, pivot, data, marks = {}, fileName = '', products) {
  const config = pivot.config;
  const split = Boolean(config.column);
  const prefix = fileName ? fileName.replace(/\.xlsx$/i, '') + '_' : '';
  const summary = wb.addWorksheet(uniqueSheetName(wb, prefix + '透视结果'));
  const titles = [...config.rows, ...(split ? pivot.columns.map(c => c.label) : []), pivot.totalLabel, '登记状态', '备注'];
  summary.addRow(titles);
  for (const row of pivot.rows) {
    const mark = marks[row.key] || {};
    const s = statuses[mark.status];
    const line = summary.addRow([...row.labels, ...(split ? row.values : []), row.total, s?.[0] || '未登记', String(mark.note || '').slice(0, 1000)]);
    if (s) line._markStyle = s;
  }
  const footer = summary.addRow([...config.rows.map((_, i) => i === 0 ? pivot.totalLabel : ''), ...(split ? pivot.columns.map(c => c.total) : []), pivot.total, '', '']);
  fitColumns(summary);
  decorate(summary, Array.from({ length: (split ? pivot.columns.length : 0) + 1 }, (_, i) => config.rows.length + i + 1));
  for (let i = 2; i < footer.number; i++) {
    const row = summary.getRow(i); const s = row._markStyle;
    row.height = Math.min(409, Math.max(30, ...row.values.slice(1).map((v, index) => {
      const width = summary.getColumn(index + 1).width - 3;
      return (String(v ?? '').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(displayWidth(line) / width)), 0)) * 16 + 10;
    })));
    if (s) row.eachCell({ includeEmpty: true }, cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s[1] } }; cell.font = { ...cell.font, color: { argb: s[2] } }; if (marks[pivot.rows[i - 2].key]?.status === 'registered') cell.numFmt = (cell.numFmt || 'General').replace(/\[Red\]/gi, ''); });
  }
  footer.font = { name: '微软雅黑', size: 11, bold: true, color: { argb: 'FF185C37' } };
  footer.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE1F1E5' } }; });
  summary.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, footer.number - 1), column: titles.length } };

  const detail = wb.addWorksheet(uniqueSheetName(wb, prefix + '筛选后明细')); detail.addRow(data.headers);
  const records = applyFilters(data.records, config.filters, config.dateRange);
  records.forEach(r => detail.addRow(data.headers.map(h => r[h] ?? '')));
  fitColumns(detail); decorate(detail);
  const settings = wb.addWorksheet(uniqueSheetName(wb, prefix + '统计口径'));
  const present = new Set(products?.values);
  const hidden = (products?.hidden || []).filter(name => present.has(name));
  settings.addRows([
    ['项目', '设置'], ...(fileName ? [['来源文件', fileName]] : []), ['行字段', config.rows.join(' / ')], ['列字段', config.column || '不分列'],
    ['统计字段', config.aggregation === 'count' ? '每条明细记录' : config.metric], ['汇总方式', modes[config.aggregation]],
    ['明细条数', pivot.recordCount], ['结果分组数', pivot.groupCount], ['生成时间', new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })],
    ...(config.dateRange ? [['日期字段', config.dateRange.field], ['开始日期（含）', config.dateRange.start || '不限'], ['结束日期（含）', config.dateRange.end || '不限']] : []),
    ['筛选条件', config.filters.length ? config.filters.map(f => `${f.field} ${f.op} ${f.value ?? ''}`).join('；') : '无字段条件'],
    ...(products?.field ? [['商品筛选', `本文件已隐藏 ${hidden.length} 种商品`]] : []),
    ...hidden.map(name => ['隐藏商品', name || '（空白）']),
    ['结果说明', '此文件为汇总结果快照；重新上传并生成以更新。全部结果导出，不受页面查找或标记视图影响。'],
    ['空值规则', '数值运算忽略空白和非数字；记录数计所有明细；去重计数忽略空白；平均值按有效数字条数计算。'],
    ['合计规则', '平均值、去重计数、最小值、最大值按全部明细重新计算，不能把各组结果直接相加。'],
    ['登记说明', '已登记行保留深绿色底色与白色文字；登记状态和备注由用户填写，不改变统计结果。'],
    ...pivot.warnings.map(w => ['提示', w]),
  ]);
  settings.columns = [{ width: 22 }, { width: 100 }]; decorate(settings);
  settings.eachRow((r, i) => { if (i > 1) r.height = Math.min(409, Math.max(32, Math.ceil(displayWidth(r.getCell(2).value) / 95) * 16 + 12)); });
}
export async function exportWorkbook(pivot, data, marks = {}) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Excel 透视工作台';
  appendSheets(wb, pivot, data, marks);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function exportFilesWorkbook(cards, marksByFile = {}) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Excel 透视工作台';
  for (const card of cards) appendSheets(wb, card.result, card.data, marksByFile[card.fileId] || {}, card.fileName, card.products);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
