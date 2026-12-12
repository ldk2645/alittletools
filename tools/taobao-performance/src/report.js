import {dailyAnalysis} from './daily-analysis.js';
import {ledgerFields} from './reconciliation.js';
import {newAnalysis,recordAnalysis,finishAnalysis} from './loss-analysis.js';
import ExcelJS from 'exceljs';
import Encryptor from 'xlsx-populate/lib/Encryptor.js';

const compoundDocument = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const fields = {
  owner: ['四级经营者'],
  platform: ['平台'],
  model: ['商品名称', '型号'],
  type: ['订单标识'],
  units: ['销量'],
  sales: ['销售额(元)', '销售额'],
  fulfillment: ['履约毛利', '履约毛利(元)'],
  department: ['部门毛利', '部门毛利(元)'],
  penalty: ['平台扣罚', '扣罚金额', '扣罚(元)'],
  logistics: ['物流费用(元)', '物流费用'],
  warehouse: ['仓储服务费'],
};
const optional = {
  ...Object.fromEntries(Object.entries(ledgerFields).map(([k,v])=>[k,[v]])),
  originalOrder: ['原始订单号'],
  transfer: ['调拨操作费'],
  cost: ['商品成本'], gross: ['进销毛利(元)'],
  erpOrder: ['ERP订单号'],
  penaltyNote: ['平台扣罚说明', '扣罚说明', '扣罚原因'],
  otherFees: ['其他费用', '其它费用', '其他费用(元)', '其它费用(元)'],
};
const amountFields = ['sales', 'fulfillment', 'department', 'penalty', 'logistics', 'warehouse', 'otherFees'];
const collator = new Intl.Collator('zh-CN', { numeric: true });
export const maxUpload = 40 * 1024 * 1024;

export class InputError extends Error {}

function normalized(value) {
  return String(value ?? '').trim().normalize('NFKC').replace(/\s/g, '');
}

function column(headers, aliases) {
  for (const alias of aliases) {
    const index = headers.indexOf(alias);
    if (index > 0) return index;
  }
  return 0;
}

function locateDetail(book) {
  const matches = [];
  for (const sheet of book.worksheets) {
    for (let index = 1; index <= Math.min(20, sheet.rowCount); index++) {
      const headers = sheet.getRow(index).values.map(normalized);
      const columns = Object.fromEntries(
        Object.entries({ ...fields, ...optional }).map(([field, aliases]) => [field, column(headers, aliases)]),
      );
      if (Object.keys(fields).every(field => columns[field])) {
        // Legacy summaries accept older headings. Reconciliation uses only audited leaves.
        columns.verifiedSales = column(headers, ['销售额(元)']);
        columns.verifiedPenalty = column(headers, ['平台扣罚']);
        columns.verifiedLogistics = column(headers, ['物流费用(元)']);
        matches.push({ sheet, index, columns });
      }
    }
  }
  if (!matches.length) {
    throw new InputError('找不到绩效汇总明细表。请检查四级经营者、平台、商品名称、订单标识、销量、销售额、两项毛利、扣罚和物流费用等列。');
  }
  if (new Set(matches.map(match => match.sheet)).size > 1) {
    throw new InputError('发现多个绩效明细工作表。请在工作簿副本中保留要分析的一个明细表。');
  }
  return matches.at(-1);
}

function readNumber(row, index, field) {
  if (!index) return 0;
  const cell = row.getCell(index);
  const value = normalized(cell.text).replace(/[,，]/g, '');
  if (value === '' || value === '-' || value === '—') return 0;
  const number = Number(value);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(number)) {
    throw new InputError(`第 ${row.number} 行的「${fields[field]?.[0] ?? optional[field][0]}」需要有效数字。`);
  }
  return number;
}

const getText = (row, index) => index ? row.getCell(index).text.trim() : '';
const newTotals = () => ({ units: 0, sales: 0, fulfillment: 0, department: 0, penalty: 0, returns: 0, logistics: 0, warehouse: 0, otherFees: 0 });
export const asCurrency = value => Number(value.toFixed(2));
const visibleLoss = value => asCurrency(value) <= -0.5;

function outputAmounts(totals) {
  const result = { ...totals };
  for (const field of amountFields) result[field] = asCurrency(totals[field]);
  result.units = Number(totals.units.toFixed(8));
  result.returns = Number(totals.returns.toFixed(8));
  result.fulfillmentMargin = totals.sales ? totals.fulfillment / totals.sales : null;
  result.departmentMargin = totals.sales ? totals.department / totals.sales : null;
  return result;
}

function aggregate(book) {
  const { sheet, index, columns } = locateDetail(book);
  const scopes = new Map();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= index) return;
    const owner = getText(row, columns.owner);
    const platform = getText(row, columns.platform);
    if (!owner || !platform) return;
    const model = getText(row, columns.model) || '（未标注型号）';
    const key = JSON.stringify([owner, platform]);
    if (!scopes.has(key)) scopes.set(key, { owner, platform, totals: newTotals(), models: new Map(), sourceRows: 0 });
    const scope = scopes.get(key);
    if (!scope.models.has(model)) scope.models.set(model, { analysis:newAnalysis(), totals: newTotals(), funding: false, platformPenalty: false, notes: new Set() });
    const entry = scope.models.get(model);
    const type = getText(row, columns.type);
    const units = readNumber(row, columns.units, 'units');
    const numbers = { units, returns: type === '逆向订单' ? Math.abs(units) : 0 };
    for (const field of amountFields) numbers[field] = readNumber(row, columns[field], field);
    for (const [field, value] of Object.entries(numbers)) {
      entry.totals[field] += value;
      scope.totals[field] += value;
    }
    recordAnalysis(entry.analysis,row,columns,numbers,type);
    scope.sourceRows++;
    if (numbers.penalty) {
      entry.platformPenalty ||= numbers.penalty < 0;
      const note = getText(row, columns.penaltyNote);
      if (note) entry.notes.add(note);
    }
    if (type === '调整列') {
      const identifiers = [getText(row, columns.originalOrder), getText(row, columns.erpOrder)];
      entry.funding ||= identifiers.some(value => /资金利息/.test(value));
    }
  });
  if (!scopes.size) throw new InputError('绩效明细表中没有同时填写四级经营者和平台的记录。');
  const reports = [...scopes.values()].map(({ owner, platform, totals, models, sourceRows }) => ({
    owner, platform, sourceRows,
    total: outputAmounts(totals),
    rows: [...models.entries()].sort(([a], [b]) => collator.compare(a, b)).map(([model, entry]) => {
      const amounts = outputAmounts(entry.totals);
      const reasons = [];
      if (visibleLoss(amounts.fulfillment) || visibleLoss(amounts.department)) {
        if (entry.funding) reasons.push('资金利息调整');
        if (entry.platformPenalty) reasons.push('平台扣罚');
        if (!reasons.length) reasons.push('毛利为负，待核查');
      }
      const loss = reasons.join('+');
      return {
        model, ...amounts, penaltyNote: [...entry.notes].join('；'), loss,
        lossAnalysis: finishAnalysis(entry.analysis, amounts),
        daily: dailyAnalysis(entry.analysis, amounts, loss)
      };
    }),
  }));
  return { sheet: sheet.name, reports, hasOtherFees: Boolean(columns.otherFees) };
}

export async function readReport(file, password = '') {
  const encrypted = file.subarray(0, 8).equals(compoundDocument);
  if (encrypted && !password) throw new InputError('此工作簿有打开密码，请输入后重试。');
  let data = file;
  if (encrypted) {
    try {
      data = await new Encryptor().decryptAsync(file, password);
    } catch {
      throw new InputError('无法解密。请检查密码，并确认文件为支持的加密 .xlsx。');
    }
  }
  if (data.subarray(0, 4).toString('hex') !== '504b0304') {
    throw new InputError(encrypted ? '解密失败，请检查密码。' : '请选择有效的 .xlsx 工作簿。');
  }
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(data, { ignoreNodes: ['drawing', 'picture', 'extLst', 'dataValidations'] });
  } catch {
    throw new InputError('无法读取 .xlsx 内容，请检查文件是否完整。');
  }
  return aggregate(book);
}
