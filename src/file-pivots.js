import { selectRows, schema, fail } from './workbooks.js';
import { buildPivot } from './pivot.js';
import { emptyPreferences, productFilter, savedConditions } from './filter-memory.js';

export function defaultConfig(info) {
  const fields = info.headers.map(h => h.name);
  const dataFields = info.headers.filter(h => !['来源文件', '来源工作表', '原始行号'].includes(h.name));
  const numeric = dataFields.filter(h => h.numeric).map(h => h.name);
  let rows = ['商品名称', '颜色及规格'].filter(h => fields.includes(h));
  if (!rows.length) rows = [dataFields.find(h => !h.numeric)?.name || dataFields[0]?.name].filter(Boolean);
  return { rows, column: '', metric: numeric.includes('数量') ? '数量' : numeric[0] || dataFields[0]?.name || '', aggregation: numeric.length ? 'sum' : 'count', filters: [] };
}

export function buildFilePivots(dataset, selections, configs = {}, prefs = emptyPreferences()) {
  if (!Array.isArray(selections) || !selections.length) throw fail('至少选择一张工作表。');
  if (!configs || typeof configs !== 'object' || Array.isArray(configs)) throw fail('透视设置格式无效。');
  if (selections.some(s => !dataset.files.some(f => f.id === s.fileId))) throw fail('选中的文件不存在，请重新导入。');
  return dataset.files.filter(f => selections.some(s => s.fileId === f.id)).map(file => {
    const selected = selections.filter(s => s.fileId === file.id);
    const card = { fileId: file.id, fileName: file.name, fingerprint: file.fingerprint, selections: selected };
    try {
      card.data = selectRows(dataset, selected);
      const { headers, recordCount, warnings } = schema(card.data);
      card.schema = { headers, recordCount, warnings };
      const { records, ...products } = productFilter(card.data, prefs, file.name);
      card.products = products;
      card.data = { ...card.data, records };
      card.config = configs[file.id] || defaultConfig(card.schema);
      if (!configs[file.id] || !Object.hasOwn(configs[file.id], 'filters')) {
        const remembered = savedConditions(prefs, file.name);
        const filters = remembered.filter(f => card.data.headers.includes(f.field));
        if (filters.length < remembered.length) card.data.warnings = [...warnings, '此表缺少部分已记住的筛选字段，仅应用了可用条件。'];
        card.config = { ...card.config, filters };
      }
      card.result = buildPivot(card.data, card.config);
      card.config = card.result.config;
    } catch (error) {
      if (!error.status || error.status >= 500) throw error;
      card.result = null; card.error = error.message;
    }
    return card;
  });
}
