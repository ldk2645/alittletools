import { fitWidths, markStorageKey } from './table-layout.js';
import { setupDateFilter } from './date-filter.js';
import { setupProductFilter } from './product-filter.js';
const $ = id => document.getElementById(id);
const modes = { sum: '求和', count: '记录数', distinct: '去重计数', avg: '平均值', min: '最小值', max: '最大值' };
const state = { catalog: null, selections: [], cards: [], configs: {}, scope: 'all', rows: [], filters: [], version: 0, busy: false, pending: false, importing: false, storageWarning: false };
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = n => n == null ? '—' : Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const label = value => value === '' ? '（空白）' : value;
const copy = value => JSON.parse(JSON.stringify(value));
let toastTimer, generateTimer, resizeObserver;
const canvas = document.createElement('canvas'), measurement = canvas.getContext('2d');
function toast(message, error = false) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').classList.toggle('error', error); $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 8000 : 3000); }
function visibleCards() { return state.cards.filter(c => state.scope === 'all' || c.fileId === state.scope); }
function cardById(id) { return state.cards.find(c => c.fileId === id); }
function setBusy(on, message = '正在生成各文件的透视表…') {
  state.busy = on; $('busyBanner').hidden = !on; $('busyText').textContent = message;
  $('uploadBtn').disabled = $('sampleBtn').disabled = state.importing;
  $('cardsContainer').classList.toggle('updating', on || state.pending);
  $('cardsContainer').setAttribute('aria-busy', String(on || state.pending));
  $('dateTools').disabled = on || state.pending || !visibleCards().some(c => c.config);
  $('productTools').disabled = on || state.pending || !visibleCards().some(c => c.products?.field);
  $('exportBtn').disabled = on || state.pending || !visibleCards().length || visibleCards().some(c => !c.result);
}
async function request(route, body, blob = false) {
  let response;
  try { response = await fetch(route, body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('无法连接本机服务，请确认工作台仍在运行。'); }
  if (!response.ok) { let message; try { message = (await response.json()).error; } catch { } throw new Error(message || `处理失败（${response.status}）`); }
  return blob ? response.blob() : response.json();
}
function bodyFor(card) { return { datasetId: state.catalog.id, fileId: card.fileId, selections: card.selections, config: card.result.config }; }
let preferenceWrites = Promise.resolve();
function savePreference(patch) {
  const saving = preferenceWrites.then(async () => { state.preferences = await request('/api/preferences/update', patch); });
  preferenceWrites = saving.catch(() => {});
  return saving;
}
const openProductFilter = setupProductFilter({ cards: () => state.cards, preferences: () => state.preferences,
  save: savePreference, refresh: generate, toast });
const updateDateLabel = setupDateFilter(visibleCards, range => {
  for (const card of visibleCards()) {
    const config = state.configs[card.fileId];
    if (!config) continue;
    if (range) config.dateRange = range;
    else delete config.dateRange;
    card.page = 1;
  }
  generate();
});
function remember(patch) {
  savePreference(patch).catch(error => toast(error.message, true));
}
function storageUnavailable() { if (!state.storageWarning) { state.storageWarning = true; toast('浏览器存储不可用，登记记录仅在当前页面保留，请及时导出。', true); } }
function markFor(card, key) { const mark = card.marks[key] || {}; return { status: mark.status === 'registered' ? 'registered' : 'none', note: String(mark.note || '') }; }
function saveMarks(card) { if (!card.storageKey) return; try { localStorage.setItem(card.storageKey, JSON.stringify(card.marks)); } catch { storageUnavailable(); } }
function restoreMarks(card, previous) {
  if (!card.result) return {};
  card.storageKey = markStorageKey(card);
  if (previous?.storageKey === card.storageKey) return previous.marks;
  try {
    const saved = localStorage.getItem(card.storageKey);
    if (saved) { const value = JSON.parse(saved); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
    // A former single-file result maps safely to one file. Combined results do not.
    if (state.catalog.files.length === 1) {
      for (const config of [card.result.config, { ...card.result.config, column: '来源文件' }]) {
        const key = `journal-marks-v1:${state.catalog.fingerprint}:${JSON.stringify({ selections: card.selections, ...config })}`;
        const old = JSON.parse(localStorage.getItem(key) || 'null');
        if (old && typeof old === 'object') {
          const marks = Object.fromEntries(card.result.rows.filter(r => old[r.key]).map(r => [r.key, old[r.key]]));
          localStorage.setItem(card.storageKey, JSON.stringify(marks)); return marks;
        }
      }
    }
  } catch { storageUnavailable(); }
  return {};
}

async function importData(files) {
  if (state.importing) return;
  if (files && (!files.length || files.some(f => !/\.xlsx$/i.test(f.name)))) return toast('请选择 .xlsx 文件，旧版 .xls 请先另存为 .xlsx。', true);
  if (files && (files.length > 8 || files.some(f => f.size > 20 * 1024 * 1024) || files.reduce((n, f) => n + f.size, 0) > 60 * 1024 * 1024)) return toast('一次最多 8 个文件，每个不超过 20 MB，合计不超过 60 MB。', true);
  state.importing = true; state.version++; clearTimeout(generateTimer); setBusy(true, '正在批量读取 Excel…');
  try {
    let body = {};
    if (files) { body = new FormData(); files.forEach(f => body.append('files', f)); }
    await preferenceWrites;
    const [catalog, prefs] = await Promise.all([request(files ? '/api/upload' : '/api/samples', body), request('/api/preferences/read', {})]);
    state.preferences = prefs;
    state.catalog = catalog; state.selections = catalog.selections; state.configs = {}; state.cards = []; state.scope = 'all';
    for (const key of ['searchInput', 'markFilter', 'sortField']) $(key).value = prefs.view[key];
    $('heatToggle').checked = prefs.view.heatToggle;
    renderSources(); $('emptyState').hidden = true; $('workspace').hidden = false;
    await generate(); toast(`已读取 ${catalog.files.length} 个文件，各自生成独立透视表。`);
  } catch (error) { toast(error.message, true); }
  finally { state.importing = false; $('fileInput').value = ''; setBusy(false); }
}
function renderSources() {
  $('sourceTitle').textContent = `数据来源 · ${state.catalog.files.length} 个文件`;
  $('sourceDescription').textContent = '自动选择明细工作表';
  $('sourceList').innerHTML = state.catalog.files.map(file => {
    const selected = state.selections.find(s => s.fileId === file.id);
    return `<div class="source-row"><strong title="${escape(file.name)}">${escape(file.name)}</strong><select class="sheet-select" data-file="${file.id}" aria-label="${escape(file.name)}的工作表"><option value="">不参与统计</option>${file.sheets.map(s => `<option value="${s.id}" ${selected?.sheetId === s.id ? 'selected' : ''}>${escape(s.name)} · ${s.rowCount} 行${s.kind === 'pivot' ? ' · 已有汇总表' : s.kind === 'detail' ? ' · 明细' : ''}</option>`).join('')}</select><label>表头第 <input type="number" data-file="${file.id}" min="1" max="20" value="${selected?.headerRow || 1}" ${selected ? '' : 'disabled'} aria-label="${escape(file.name)}表头行"> 行</label></div>`;
  }).join('');
}
async function generate() {
  clearTimeout(generateTimer); state.pending = false;
  if (!state.catalog) return;
  const version = ++state.version; setBusy(true);
  try {
    await preferenceWrites;
    const response = await request('/api/file-pivots', { datasetId: state.catalog.id, selections: state.selections, configs: state.configs });
    if (version !== state.version) return;
    const old = new Map(state.cards.map(c => [c.fingerprint, c]));
    state.cards = response.cards.map(card => {
      const previous = old.get(card.fingerprint);
      card.marks = restoreMarks(card, previous); card.page = previous?.page || 1; card.selected = new Set();
      card.result?.rows.forEach((row, index) => { row.index = index; });
      if (card.config) state.configs[card.fileId] = copy(card.config);
      return card;
    });
    if (state.scope !== 'all' && !cardById(state.scope)) state.scope = 'all';
    renderTabs(); renderSettings(); renderCards();
  } catch (error) {
    if (version === state.version) { state.cards = []; renderTabs(); renderCards(); toast(error.message, true); }
  } finally { if (version === state.version) setBusy(false); }
}
function targetSchema() {
  const schemas = visibleCards().map(c => c.schema).filter(Boolean);
  if (!schemas.length) return { headers: [] };
  return { headers: schemas[0].headers.filter(h => schemas.every(s => s.headers.some(v => v.name === h.name))).map(h => ({ ...h, numeric: schemas.every(s => s.headers.find(v => v.name === h.name)?.numeric) })) };
}
function fields() { return targetSchema().headers.map(h => h.name); }
function options(names, selected, empty = false) { return (empty ? '<option value="">不分列</option>' : '') + names.map(name => `<option value="${escape(name)}" ${name === selected ? 'selected' : ''}>${escape(name)}</option>`).join(''); }
function renderTabs() {
  const tabs = [{ fileId: 'all', fileName: '全部文件', count: state.cards.length }, ...state.cards.map(c => ({ ...c, count: c.result?.groupCount ?? '!' }))];
  $('fileTabs').innerHTML = tabs.map(c => `<button role="tab" type="button" aria-selected="${state.scope === c.fileId}" tabindex="${state.scope === c.fileId ? 0 : -1}" data-filetab="${c.fileId}" title="${escape(c.fileName)}">${escape(c.fileName.replace(/\.xlsx$/i, ''))}<span>${fmt(c.count) === 'NaN' ? '!' : c.count}</span></button>`).join('');
}
function setScope(scope) { state.scope = scope; renderTabs(); renderSettings(); renderCards(); setBusy(state.busy); }
function renderSettings() {
  const names = fields(), usable = names.filter(n => !['来源文件', '来源工作表', '原始行号'].includes(n));
  $('configFields').disabled = !usable.length;
  $('configScopeHint').textContent = !usable.length ? '文件字段不一致，请切换到某个文件后单独设置。' : state.scope === 'all' ? '设置应用到全部文件，各文件仍独立统计。' : `仅调整「${cardById(state.scope)?.fileName}」。`;
  const config = visibleCards().find(c => c.config)?.config || {};
  state.rows = (config.rows || []).filter(n => names.includes(n));
  if (!state.rows.length && usable.length) state.rows = [usable[0]];
  state.filters = copy(config.filters || []).filter(f => names.includes(f.field));
  $('columnField').innerHTML = options(names, config.column || '', true);
  const numeric = targetSchema().headers.filter(h => h.numeric).map(h => h.name);
  $('metricField').innerHTML = options(names, names.includes(config.metric) ? config.metric : numeric[0] || usable[0]);
  $('aggregation').value = config.aggregation || (numeric.length ? 'sum' : 'count');
  $('metricField').disabled = $('aggregation').value === 'count';
  renderRows(); renderFilters();
}
function renderRows() {
  $('rowFields').innerHTML = state.rows.map((name, index) => `<div class="row-field"><select id="row${index}" data-row="${index}" aria-label="第 ${index + 1} 个行分组字段">${options(fields(), name)}</select>${state.rows.length > 1 ? `<button type="button" class="remove-button" data-remove-row="${index}" aria-label="移除第 ${index + 1} 个行字段">×</button>` : ''}</div>`).join('');
  $('addRowBtn').disabled = state.rows.length >= 3;
  const templates = { product: ['商品名称', '颜色及规格'], shop: ['店铺名称'], warehouse: ['发货仓', '状态'] };
  document.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('active', JSON.stringify(state.rows) === JSON.stringify(templates[b.dataset.preset])));
}
function renderFilters() {
  const ops = { eq: '等于', ne: '不等于', contains: '包含', gte: '大于等于', lte: '小于等于', empty: '为空', notempty: '不为空' };
  $('noFilters').hidden = state.filters.length > 0;
  $('filters').innerHTML = state.filters.map((f, index) => `<div class="filter-row" data-filter="${index}"><select data-prop="field" aria-label="筛选字段">${options(fields(), f.field)}</select><select data-prop="op" aria-label="筛选方式">${Object.entries(ops).map(([value, title]) => `<option value="${value}" ${f.op === value ? 'selected' : ''}>${title}</option>`).join('')}</select><button type="button" class="remove-button" data-remove-filter="${index}" aria-label="移除此筛选">×</button><input data-prop="value" value="${escape(f.value)}" placeholder="输入筛选值" aria-label="筛选值" ${['empty', 'notempty'].includes(f.op) ? 'disabled' : ''}></div>`).join('');
  $('addFilterBtn').disabled = state.filters.length >= 8;
}
function applyDraft(immediate = false, editFilters = false) {
  const config = { rows: [...state.rows], column: $('columnField').value, metric: $('metricField').value, aggregation: $('aggregation').value };
  for (const card of visibleCards()) {
    const filters = editFilters ? state.filters : state.configs[card.fileId]?.filters || [];
    const previous = state.configs[card.fileId];
    state.configs[card.fileId] = { ...previous, ...(!editFilters || !previous ? copy(config) : {}), filters: copy(filters) };
  }
  if (editFilters && state.filters.every(f => !['gte', 'lte'].includes(f.op) || /\d/.test(f.value))) {
    remember({ type: 'conditions', files: state.scope === 'all' ? 'all' : [cardById(state.scope).fileName], conditions: copy(state.filters) });
  }
  clearTimeout(generateTimer); state.version++; state.pending = true; setBusy(false);
  if (immediate) generate(); else generateTimer = setTimeout(generate, 350);
}
function visibleRows(card) {
  const q = $('searchInput').value.trim().toLocaleLowerCase(), status = $('markFilter').value;
  const rows = card.result.rows.filter(row => {
    const mark = markFor(card, row.key);
    return (status === 'all' || status === mark.status) && (!q || [...row.labels, mark.note].join(' ').toLocaleLowerCase().includes(q));
  });
  const sort = $('sortField').value;
  rows.sort((a, b) => sort === 'name' ? a.labels.join(' ').localeCompare(b.labels.join(' '), 'zh-CN', { numeric: true }) : sort === 'asc' ? (a.total ?? Infinity) - (b.total ?? Infinity) : (b.total ?? -Infinity) - (a.total ?? -Infinity));
  return rows;
}
function registeredCount(card) { return card.result?.rows.filter(r => markFor(card, r.key).status === 'registered').length || 0; }
function metricTitle(result) { return result.config.aggregation === 'count' ? '记录数' : result.config.metric + (result.config.aggregation === 'sum' ? '' : ' · ' + modes[result.config.aggregation]); }
function renderCard(card) {
  const result = card.result, id = card.fileId;
  if (!result) return `<section class="file-card card" data-card="${id}"><div class="file-card-heading"><div class="file-title"><span class="file-icon">X</span><h3>${escape(card.fileName)}</h3></div><button class="button small secondary" data-config="${id}">调整设置</button></div><div class="warning">${escape(card.error || '请检查工作表设置。')}</div></section>`;
  const range = result.config.dateRange;
  const dateText = range ? ' · ' + range.field + ' ' + (range.start === range.end ? range.start : (range.start || '不限') + ' 至 ' + (range.end || '不限')) : '';
  const rows = visibleRows(card), split = Boolean(result.config.column), registered = registeredCount(card);
  card.page = Math.min(Math.max(1, card.page), Math.ceil(rows.length / 25) || 1);
  const page = rows.slice((card.page - 1) * 25, card.page * 25);
  let max = 1; for (const row of result.rows) for (const v of row.values) if (v != null) max = Math.max(max, Math.abs(v));
  const heat = v => $('heatToggle').checked && v != null ? ` style="background:rgba(${v < 0 ? '192,63,81' : '33,115,70'},${Math.abs(v) / max * .19 + .025})"` : '';
  const titles = [...result.config.rows, ...(split ? result.columns.map(c => c.label) : []), metricTitle(result)];
  const excluded = new Set(card.products.hidden), hiddenCount = card.products.values.filter(name => excluded.has(name)).length;
  function header(title, index) {
    if (index < result.config.rows.length && title === card.products.field) {
      return `<th><button type="button" data-products="${id}" class="column-filter ${hiddenCount ? 'active' : ''}" aria-haspopup="dialog" aria-label="筛选${escape(card.fileName)}的商品">${escape(title)} <i class="funnel" aria-hidden="true"></i></button></th>`;
    }
    return `<th class="${index >= result.config.rows.length ? 'num' : ''}">${escape(title)}</th>`;
  }
  return `<section class="file-card card" data-card="${id}"><div class="file-card-heading"><div class="file-title"><span class="file-icon">X</span><div><h3 title="${escape(card.fileName)}">${escape(card.fileName)}</h3><p>${fmt(result.recordCount)} 条明细 · ${fmt(result.groupCount)} 个分组 · ${escape(result.config.rows.join(' / ') + dateText)}</p></div></div><div class="file-card-actions">${hiddenCount ? `<button class="filter-badge" data-products="${id}" aria-haspopup="dialog">已隐藏 ${hiddenCount} 种商品</button>` : ''}<span class="card-progress ${registered ? 'has-registered' : ''}">已登记 ${registered} · 待登记 ${Math.max(0,result.groupCount-registered)}</span><button class="button small quiet" data-config="${id}" aria-label="设置${escape(card.fileName)}">设置</button><button class="button small secondary" data-export="${id}" aria-label="导出${escape(card.fileName)}">导出本表</button></div></div>${result.warnings.map(w => `<div class="warning">${escape(w)}</div>`).join('')}<div class="table-wrap" data-table-file="${id}" tabindex="0" aria-label="${escape(card.fileName)}透视表，可横向滚动"><table class="pivot-table"><colgroup>${Array.from({ length: titles.length + 2 }, () => '<col>').join('')}</colgroup><thead><tr><th class="select-cell"><input type="checkbox" data-select-page="${id}" aria-label="选择${escape(card.fileName)}本页全部分组" ${page.length && page.every(r => card.selected.has(r.key)) ? 'checked' : ''}></th>${titles.map(header).join('')}<th class="mark-cell">登记 / 备注</th></tr></thead><tbody>${page.map(row => {
    const mark = markFor(card, row.key), enrolled = mark.status === 'registered';
    return `<tr class="${enrolled ? 'is-registered' : ''}"><td class="select-cell"><input type="checkbox" data-select-row="${id}" data-index="${row.index}" aria-label="选择${escape(card.fileName + ' ' + row.labels.join(' '))}" ${card.selected.has(row.key) ? 'checked' : ''}></td>${row.labels.map(value => `<td class="dimension-cell" title="${escape(label(value))}">${escape(label(value))}</td>`).join('')}${split ? row.values.map(value => `<td class="num"${heat(value)}>${fmt(value)}</td>`).join('') : ''}<td class="num total-cell"><button class="total-drill" data-details="${id}" data-index="${row.index}" title="查看 ${row.recordCount} 条对应明细" aria-label="查看${escape(card.fileName)} ${escape(row.labels.join(' / '))}的${row.recordCount}条明细">${fmt(row.total)}</button></td><td class="mark-cell"><div class="mark-actions"><button type="button" class="registration-dot" data-register="${id}" data-index="${row.index}" aria-pressed="${enrolled}" aria-label="${enrolled ? '已登记，点击取消' : '未登记，点击登记'}：${escape(card.fileName + ' / ' + row.labels.join(' / '))}" title="${enrolled ? '已登记，点击取消' : '点击登记'}"><span aria-hidden="true">${enrolled ? '✓' : ''}</span></button><button class="note-button" data-note="${id}" data-index="${row.index}" aria-label="编辑${escape(card.fileName + ' ' + row.labels.join(' '))}的备注">备注</button></div>${mark.note ? `<span class="row-note" title="${escape(mark.note)}">${escape(mark.note)}</span>` : ''}</td></tr>`;
  }).join('')}</tbody>${result.rows.length ? `<tfoot><tr><td></td><td colspan="${result.config.rows.length}">本文件${escape(result.totalLabel)}</td>${split ? result.columns.map(c => `<td class="num">${fmt(c.total)}</td>`).join('') : ''}<td class="num">${fmt(result.total)}</td><td>${registered} 组已登记</td></tr></tfoot>` : ''}</table>${!rows.length ? '<div class="no-results">没有符合当前筛选条件的分组</div>' : ''}</div><div class="table-footer"><span>${rows.length ? `显示 ${(card.page - 1) * 25 + 1}–${Math.min(card.page * 25, rows.length)} / ${rows.length} 组` : '显示 0 组'}<span class="footer-tip">点击汇总值查看明细</span></span><div class="pagination"><button class="icon-button" data-page="${id}" data-delta="-1" ${card.page <= 1 ? 'disabled' : ''} aria-label="${escape(card.fileName)}上一页">‹</button><span>${card.page} / ${Math.ceil(rows.length / 25) || 1}</span><button class="icon-button" data-page="${id}" data-delta="1" ${card.page * 25 >= rows.length ? 'disabled' : ''} aria-label="${escape(card.fileName)}下一页">›</button></div></div></section>`;
}
function renderCards() {
  updateDateLabel();
  resizeObserver?.disconnect();
  $('cardsContainer').innerHTML = visibleCards().map(renderCard).join('') || '<div class="no-results card">请在数据来源中选择参与统计的工作表。</div>';
  const cards = visibleCards(), good = cards.filter(c => c.result), groups = good.reduce((n, c) => n + c.result.groupCount, 0), records = good.reduce((n, c) => n + c.result.recordCount, 0), registered = good.reduce((n, c) => n + registeredCount(c), 0);
  $('scopeSummary').textContent = `${cards.length} 张独立透视表 · ${fmt(records)} 条明细 · 每个文件分别登记`;
  $('resultCaption').textContent = `${cards.length} 个文件 · ${fmt(groups)} 个分组 · 已登记 ${fmt(registered)} 组`;
  $('exportBtn').textContent = state.scope === 'all' ? `导出全部结果（${cards.length} 份）` : '导出当前文件';
  $('summaryContent').innerHTML = good.map(c => `<div class="summary-row"><strong>${escape(c.fileName)}</strong><span>${fmt(c.result.recordCount)} 条明细</span><span>${escape(c.result.totalLabel)} ${fmt(c.result.total)}</span><span>已登记 ${registeredCount(c)} / ${c.result.groupCount}</span></div>`).join('');
  const selected = cards.reduce((n, c) => n + (c.selected?.size || 0), 0); $('bulkBar').hidden = !selected; $('selectedCount').textContent = `已选择 ${selected} 组`;
  resizeObserver = new ResizeObserver(entries => entries.forEach(entry => fitTable(entry.target)));
  document.querySelectorAll('[data-table-file]').forEach(wrap => resizeObserver.observe(wrap));
  setBusy(state.busy);
}
function fitTable(wrap) {
  const card = cardById(wrap.dataset.tableFile), result = card?.result, width = wrap.clientWidth;
  if (!result || !width || wrap.dataset.fitted === String(width)) return;
  wrap.dataset.fitted = String(width); measurement.font = getComputedStyle(wrap).font;
  const measure = value => Math.max(0, ...String(value ?? '').split('\n').map(line => measurement.measureText(line).width)) + 32;
  const compact = width < 640, minimum = [compact ? 34 : 42], preferred = [...minimum], flexible = [false];
  result.config.rows.forEach((field, index) => {
    const min = compact ? (index ? 86 : 108) : (index ? 128 : 170);
    let ideal = measure(field) + (field === card.products.field ? 24 : 0); for (const row of result.rows) ideal = Math.max(ideal, measure(label(row.labels[index])));
    minimum.push(min); preferred.push(Math.min(520, Math.max(min, ideal))); flexible.push(true);
  });
  if (result.config.column) result.columns.forEach((column, index) => {
    let ideal = measure(column.label); for (const row of result.rows) ideal = Math.max(ideal, measure(fmt(row.values[index])));
    minimum.push(compact ? 66 : 78); preferred.push(Math.min(180, Math.max(78, ideal))); flexible.push(false);
  });
  let ideal = measure(metricTitle(result)); for (const row of result.rows) ideal = Math.max(ideal, measure(fmt(row.total)));
  minimum.push(compact ? 66 : 80); preferred.push(Math.max(minimum.at(-1), Math.min(190, ideal))); flexible.push(false);
  minimum.push(compact ? 110 : 142); preferred.push(minimum.at(-1)); flexible.push(false);
  const widths = fitWidths(preferred, minimum, flexible, width), table = wrap.querySelector('table');
  table.style.width = widths.reduce((n, v) => n + v, 0) + 'px';
  table.querySelectorAll('col').forEach((col, index) => { col.style.width = widths[index] + 'px'; });
}

async function showDetails(card, row, page = 1) {
  const context = { card, row, page }; state.detail = context;
  if (!$('detailDialog').open) $('detailDialog').showModal();
  $('detailSubtitle').textContent = card.fileName + ' / ' + row.labels.map(label).join(' / ');
  try {
    const result = await request('/api/details', { ...bodyFor(card), rowKey: row.key, page });
    if (state.detail !== context) return;
    context.page = result.page; context.pages = Math.ceil(result.total / 50) || 1;
    const preferred = ['来源文件', '原始行号', '商品名称', '颜色及规格', '数量', '状态'];
    const headers = [...preferred.filter(h => result.headers.includes(h)), ...result.headers.filter(h => !preferred.includes(h))];
    $('detailTable').innerHTML = `<thead><tr>${headers.map(h => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${result.rows.map(r => `<tr>${headers.map(h => `<td title="${escape(r[h])}">${escape(r[h])}</td>`).join('')}</tr>`).join('')}</tbody>`;
    $('detailCount').textContent = `${fmt(result.total)} 条本文件明细 · 原始行号可回到 Excel 核查`;
    $('detailPage').textContent = `${result.page} / ${context.pages}`; $('detailPrev').disabled = result.page <= 1; $('detailNext').disabled = result.page >= context.pages;
  } catch (error) { toast(error.message, true); }
}
async function exportCards(cards) {
  if (state.busy || state.pending || cards.some(c => !c.result)) return;
  setBusy(true, '正在按文件导出透视结果与登记记录…');
  try {
    const configs = Object.fromEntries(cards.map(c => [c.fileId, c.result.config]));
    const marksByFile = Object.fromEntries(cards.map(c => [c.fileId, Object.fromEntries(c.result.rows.map(row => [row.key, markFor(c, row.key)]))]));
    const blob = await request('/api/export-files', { datasetId: state.catalog.id, selections: cards.flatMap(c => c.selections), configs, marksByFile }, true);
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url;
    a.download = (cards.length === 1 ? cards[0].fileName.replace(/\.xlsx$/i, '') : '各文件') + '_透视结果.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast(`已导出 ${cards.length} 个文件的独立结果，登记颜色和备注已保留。`);
  } catch (error) { toast(error.message, true); } finally { setBusy(false); }
}

$('productTools').addEventListener('click', () => openProductFilter(state.scope));
$('uploadBtn').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', e => { if (e.target.files.length) importData([...e.target.files]); });
$('sampleBtn').addEventListener('click', () => importData());
$('dropZone').addEventListener('click', () => $('fileInput').click());
$('dropZone').addEventListener('keydown', e => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); $('fileInput').click(); } });
for (const name of ['dragenter', 'dragover']) $('dropZone').addEventListener(name, e => { e.preventDefault(); $('dropZone').classList.add('dragging'); });
for (const name of ['dragleave', 'drop']) $('dropZone').addEventListener(name, e => { e.preventDefault(); $('dropZone').classList.remove('dragging'); if (name === 'drop') importData([...e.dataTransfer.files]); });
$('fileTabs').addEventListener('click', e => { const button = e.target.closest('[data-filetab]'); if (button) setScope(button.dataset.filetab); });
$('fileTabs').addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const buttons = [...$('fileTabs').querySelectorAll('button')], index = buttons.indexOf(e.target); if (index < 0) return;
  e.preventDefault(); const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (index + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  const scope = buttons[next].dataset.filetab; setScope(scope); $('fileTabs').querySelector(`[data-filetab="${scope}"]`).focus();
});
$('settingsToggle').addEventListener('click', () => { const expanded = $('configPanel').hidden; $('configPanel').hidden = !expanded; $('settingsToggle').setAttribute('aria-expanded', String(expanded)); $('settingsToggle').textContent = expanded ? '收起设置' : '透视设置'; });
$('sourceList').addEventListener('change', e => {
  const fileId = e.target.dataset.file; if (!fileId) return;
  if (e.target.classList.contains('sheet-select')) {
    state.selections = state.selections.filter(s => s.fileId !== fileId);
    const sheet = state.catalog.files.find(f => f.id === fileId).sheets.find(s => s.id === e.target.value);
    if (sheet) state.selections.push({ fileId, sheetId: sheet.id, headerRow: sheet.headerRow });
  } else { const selected = state.selections.find(s => s.fileId === fileId); if (selected) selected.headerRow = Number(e.target.value); }
  if (state.configs[fileId]) delete state.configs[fileId].dateRange;
  renderSources(); generate();
});
$('rowFields').addEventListener('change', e => { if (e.target.dataset.row != null) { state.rows[Number(e.target.dataset.row)] = e.target.value; applyDraft(); } });
$('rowFields').addEventListener('click', e => { if (e.target.dataset.removeRow != null) { state.rows.splice(Number(e.target.dataset.removeRow), 1); renderRows(); applyDraft(); } });
$('addRowBtn').addEventListener('click', () => { const next = fields().find(h => !state.rows.includes(h) && h !== $('columnField').value); if (next && state.rows.length < 3) { state.rows.push(next); renderRows(); applyDraft(); } });
for (const id of ['columnField', 'metricField', 'aggregation']) $(id).addEventListener('change', () => { $('metricField').disabled = $('aggregation').value === 'count'; applyDraft(); });
document.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => {
  const templates = { product: ['商品名称', '颜色及规格'], shop: ['店铺名称'], warehouse: ['发货仓', '状态'] }, rows = templates[button.dataset.preset];
  if (!rows.every(h => fields().includes(h))) return toast('当前设置范围缺少所需字段，请切换到具体文件设置。', true);
  state.rows = [...rows]; $('columnField').value = '';
  if (fields().includes('数量')) { $('metricField').value = '数量'; $('aggregation').value = 'sum'; $('metricField').disabled = false; }
  renderRows(); applyDraft();
}));
$('addFilterBtn').addEventListener('click', () => { if (state.filters.length < 8) { state.filters.push({ field: fields().includes('状态') ? '状态' : fields()[0], op: 'contains', value: '' }); renderFilters(); applyDraft(false, true); } });
$('filters').addEventListener('input', e => { const row = e.target.closest('[data-filter]'); if (row && e.target.dataset.prop) { state.filters[Number(row.dataset.filter)][e.target.dataset.prop] = e.target.value; applyDraft(false, true); } });
$('filters').addEventListener('change', e => { if (e.target.dataset.prop === 'op') renderFilters(); });
$('filters').addEventListener('click', e => { if (e.target.dataset.removeFilter != null) { state.filters.splice(Number(e.target.dataset.removeFilter), 1); renderFilters(); applyDraft(false, true); } });
$('generateBtn').addEventListener('click', () => applyDraft(true));
for (const id of ['searchInput', 'markFilter', 'sortField', 'heatToggle']) $(id).addEventListener(id === 'searchInput' ? 'input' : 'change', () => { remember({ type: 'view', key: id, value: id === 'heatToggle' ? $(id).checked : $(id).value }); state.cards.forEach(c => { c.page = 1; }); renderCards(); });
$('cardsContainer').addEventListener('change', e => {
  const fileId = e.target.dataset.selectPage || e.target.dataset.selectRow, card = cardById(fileId); if (!card?.result) return;
  const rows = e.target.dataset.selectPage ? visibleRows(card).slice((card.page - 1) * 25, card.page * 25) : [card.result.rows[Number(e.target.dataset.index)]];
  rows.forEach(row => e.target.checked ? card.selected.add(row.key) : card.selected.delete(row.key)); renderCards();
});
$('cardsContainer').addEventListener('click', e => {
  if (state.busy || state.pending) return;
  const target = e.target.closest('button'); if (!target) return;
  if (target.dataset.products) return openProductFilter(target.dataset.products);
  const data = target.dataset, fileId = data.register || data.note || data.details || data.config || data.export || data.page;
  const card = cardById(fileId); if (!card) return;
  const row = card.result?.rows[Number(data.index)];
  if (data.register) {
    const mark = markFor(card, row.key); card.marks[row.key] = { ...mark, status: mark.status === 'registered' ? 'none' : 'registered' }; saveMarks(card); renderCards();
    (document.querySelector(`[data-register="${fileId}"][data-index="${data.index}"]`) || $('markFilter')).focus({ preventScroll: true });
  } else if (data.note) { state.editor = { card, key: row.key }; $('markRowLabel').textContent = card.fileName + ' / ' + row.labels.map(label).join(' / '); $('markNote').value = markFor(card, row.key).note; $('markDialog').showModal(); }
  else if (data.details) showDetails(card, row);
  else if (data.export) exportCards([card]);
  else if (data.page) { card.page += Number(data.delta); renderCards(); }
  else if (data.config) { setScope(fileId); $('configPanel').hidden = false; $('settingsToggle').setAttribute('aria-expanded', 'true'); $('settingsToggle').textContent = '收起设置'; $('configPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
});
$('markForm').addEventListener('submit', e => { e.preventDefault(); const { card, key } = state.editor; card.marks[key] = { ...markFor(card, key), note: $('markNote').value.trim() }; saveMarks(card); $('markDialog').close(); renderCards(); toast('备注已保存'); });
$('bulkApply').addEventListener('click', () => { visibleCards().forEach(card => { card.selected.forEach(key => { card.marks[key] = { ...markFor(card, key), status: $('bulkStatus').value }; }); saveMarks(card); card.selected.clear(); }); renderCards(); });
$('clearSelection').addEventListener('click', () => { visibleCards().forEach(c => c.selected.clear()); renderCards(); });
$('exportBtn').addEventListener('click', () => exportCards(visibleCards()));
document.querySelectorAll('.close-dialog').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
$('detailPrev').addEventListener('click', () => showDetails(state.detail.card, state.detail.row, state.detail.page - 1));
$('detailNext').addEventListener('click', () => showDetails(state.detail.card, state.detail.row, state.detail.page + 1));
