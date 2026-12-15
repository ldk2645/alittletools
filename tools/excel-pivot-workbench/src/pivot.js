import { calendarDay, matchesDate } from './dates.js';
import { fail, toNumber } from './workbooks.js';

const aggregates = new Set(['sum', 'count', 'distinct', 'avg', 'min', 'max']);
export function validateConfig(data, raw) {
  const rows = raw.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 3 || new Set(rows).size !== rows.length) throw fail('请选择 1 至 3 个不同的行字段。');
  const column = raw.column || '';
  const aggregation = raw.aggregation || 'sum', metric = raw.metric || '';
  if (!aggregates.has(aggregation)) throw fail('不支持的汇总方式。');
  for (const field of [...rows, column, aggregation === 'count' ? '' : metric].filter(Boolean)) {
    if (!data.headers.includes(field)) throw fail(`找不到字段「${field}」，请重新选择。`);
  }
  if (aggregation !== 'count' && !metric) throw fail('请选择统计字段。');
  if (column && rows.includes(column)) throw fail('列字段不能同时作为行字段。');
  const filters = raw.filters || [];
  if (!Array.isArray(filters) || filters.length > 8) throw fail('最多设置 8 个筛选条件。');
  for (const f of filters) {
    if (!data.headers.includes(f.field) || !['eq', 'ne', 'contains', 'gte', 'lte', 'empty', 'notempty'].includes(f.op)) throw fail('筛选条件无效。');
    if (['gte', 'lte'].includes(f.op) && toNumber(f.value) === null) throw fail('数值筛选需要填写有效数字。');
  }
  const config = { rows, column, aggregation, metric, filters };
  if (raw.dateRange != null) {
    const { field, start = '', end = '' } = raw.dateRange;
    if (!data.headers.includes(field)) throw fail('找不到日期字段，请重新选择或清除日期筛选。');
    if (![start, end].every(v => v === '' || (typeof v === 'string' && calendarDay(v, field) === v))) throw fail('日期无效，请使用年-月-日。');
    if (start && end && start > end) throw fail('开始日期不能晚于结束日期。');
    if (start || end) config.dateRange = { field, start, end };
  }
  return config;
}

export function applyFilters(records, filters, dateRange, stats) {
  return records.filter(r => filters.every(f => {
    const v = r[f.field] ?? '', value = f.value ?? '';
    switch (f.op) {
      case 'eq': return String(v) === String(value);
      case 'ne': return String(v) !== String(value);
      case 'contains': return String(v).toLocaleLowerCase().includes(String(value).toLocaleLowerCase());
      case 'empty': return v === '';
      case 'notempty': return v !== '';
      case 'gte': return toNumber(v) !== null && toNumber(v) >= toNumber(value);
      case 'lte': return toNumber(v) !== null && toNumber(v) <= toNumber(value);
      default: return false;
    }
  }) && matchesDate(r, dateRange, stats));
}

function state() { return { count: 0, sum: 0, valid: 0, min: Infinity, max: -Infinity, unique: new Set() }; }
function add(s, v, mode) {
  s.count++;
  if (mode === 'distinct') { if (v !== '' && v != null) s.unique.add(String(v)); return; }
  if (mode === 'count') return;
  const n = toNumber(v);
  if (n !== null) { s.sum += n; s.valid++; s.min = Math.min(s.min, n); s.max = Math.max(s.max, n); }
}
function value(s, mode) {
  if (!s) return null;
  if (mode === 'count') return s.count;
  if (mode === 'distinct') return s.unique.size;
  if (!s.valid) return null;
  return { sum: s.sum, avg: s.sum / s.valid, min: s.min, max: s.max }[mode];
}
const label = v => String(v ?? '');
export const groupKey = (record, fields) => JSON.stringify(fields.map(f => label(record[f])));

export function buildPivot(data, raw) {
  const config = validateConfig(data, raw);
  const dates = { missing: 0 };
  const records = applyFilters(data.records, config.filters, config.dateRange, dates);
  const groups = new Map(), columns = new Map(); const grand = state(); let invalid = 0, blanks = 0;
  for (const record of records) {
    const rk = groupKey(record, config.rows);
    const ck = config.column ? label(record[config.column]) : '__all__';
    if (!groups.has(rk)) groups.set(rk, { key: rk, labels: config.rows.map(f => label(record[f])), cells: new Map(), total: state() });
    const group = groups.get(rk);
    if (!columns.has(ck)) columns.set(ck, state());
    if (!group.cells.has(ck)) group.cells.set(ck, state());
    const v = record[config.metric];
    for (const s of [group.cells.get(ck), group.total, columns.get(ck), grand]) add(s, v, config.aggregation);
    if (!['count', 'distinct'].includes(config.aggregation) && toNumber(v) === null) { if (v === '' || v == null) blanks++; else invalid++; }
    if (groups.size > 5000 || columns.size > 40) throw fail('结果超过 5,000 个分组或 40 个对比列，请添加筛选或减少分组字段。');
  }
  const keys = [...columns.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  if (!config.column && !keys.length) keys.push('__all__');
  const result = [...groups.values()].map(g => ({ key: g.key, labels: g.labels,
    values: keys.map(k => value(g.cells.get(k), config.aggregation)),
    total: value(g.total, config.aggregation), recordCount: g.total.count }));
  result.sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity) || a.key.localeCompare(b.key, 'zh-CN'));
  const warnings = [...data.warnings];
  if (dates.missing) warnings.push(`「${config.dateRange.field}」有 ${dates.missing} 条明细日期为空或无效，已排除。`);
  if (invalid || blanks) warnings.push(`统计字段中 ${invalid} 条非数字、${blanks} 条空值未参与数值计算；请在明细中核查。`);
  if (['应付金额', '已付金额'].includes(config.metric)) warnings.push('订单金额可能在商品明细中重复。按金额求和前，请确认每行金额的含义；本工具不会自动去重订单金额。');
  return { config, rows: result, columns: keys.map(k => ({ key: k, label: k === '__all__' && !config.column ? '汇总值' : k || '（空白）', total: value(columns.get(k), config.aggregation) })),
    total: value(grand, config.aggregation), recordCount: records.length, sourceCount: data.records.length,
    groupCount: result.length, invalid, blanks, warnings,
    totalLabel: ({ sum: '合计', count: '记录数', distinct: '去重计数', avg: '整体平均', min: '整体最小', max: '整体最大' })[config.aggregation] };
}
