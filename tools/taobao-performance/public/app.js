const $ = id => document.getElementById(id);
const formatMoney = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatInteger = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
const formatUnits = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const formatRate = new Intl.NumberFormat('zh-CN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const sorting = new Intl.Collator('zh-CN');
const token = document.querySelector('meta[name=workbench-token]').content;
const upload = $('upload');
let workbook;
let notes = new Map();
let report;

function element(tag, value = '', type = '') {
  const result = document.createElement(tag);
  result.textContent = value;
  result.className = type;
  return result;
}

function numberCell(value, formatter, type = '') {
  const displayed = formatter === formatInteger && Math.abs(value) < 0.5 ? 0 : value;
  return element('td', value === null ? '—' : formatter.format(displayed), `number ${type} ${displayed < 0 ? 'negative' : ''}`);
}

function setMessage(text, error = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', error);
}

function choices(select, values, preferred) {
  const sorted = [...new Set(values)].sort(sorting.compare);
  select.replaceChildren(...sorted.map(value => new Option(value, value)));
  if (sorted.includes(preferred)) select.value = preferred;
}

function preferredPlatform(options) {
  if (options.includes('淘宝天猫')) return '淘宝天猫';
  return '淘宝';
}

function setPlatforms(preferred) {
  const values = workbook.reports.filter(item => item.owner === $('owner').value).map(item => item.platform);
  choices($('platform'), values, values.includes(preferred) ? preferred : preferredPlatform(values));
}

const passwordSuffix = /(\d{6})\.xlsx$/i;
upload.elements.workbook.addEventListener('change', () => {
  const name = upload.elements.workbook.files[0]?.name || '';
  $('file-name').textContent = name.replace(passwordSuffix, '••••••.xlsx') || '未选择文件';
});

upload.addEventListener('submit', async event => {
  event.preventDefault();
  const file = upload.elements.workbook.files[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size === 0 || file.size > 40 * 1024 * 1024) {
    return setMessage('请选择不超过 40 MB 的 .xlsx 工作簿。', true);
  }
  $('import-button').disabled = true;
  $('results').hidden = true;
  setMessage('正在读取工作簿并汇总型号，请稍候。');
  try {
    const response = await fetch('/api/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Workbench-Token': token,
        'X-Workbook-Password': encodeURIComponent(upload.elements.password.value || file.name.match(passwordSuffix)?.[1] || ''),
      },
      body: file,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    workbook = result;
    notes = new Map(); manual.clear(); activeModel=null; orderList=[]; $("orders").replaceChildren();
    const current = workbook.reports.find(item => item.owner === $('owner').value && item.platform === $('platform').value);
    const preferred = current || workbook.reports.find(item => item.preferred);
    choices($('owner'), workbook.reports.map(item => item.owner), preferred?.owner || $('owner').value);
    setPlatforms(preferred?.platform || $('platform').value);
    upload.elements.password.value = '';
    setMessage(['已导入 ' + $('file-name').textContent, workbook.sheet, workbook.notesWarning].filter(Boolean).join(' · '));
    $('results').hidden = false;
    render();
  } catch (error) {
    $('results').hidden = !workbook;
    setMessage(error.message || '无法导入工作簿，请重试。', true);
  } finally {
    $('import-button').disabled = false;
  }
});

function noteKey(row) {
  return JSON.stringify([workbook.workbookId,report.owner, report.platform, row.model]);
}

function noteText(row) {
  return notes.get(noteKey(row)) ?? row.daily.penalty ?? row.penaltyNote;
}

function manualReason(row) {
  return manual.get(noteKey(row)) ?? row.daily.reason ?? '';
}

function dailyReason(row) {
  return manualReason(row).trim() || row.daily.summary;
}

function summaryCells(row) {
  return [
    numberCell(row.units, formatUnits),
    numberCell(row.sales, formatInteger),
    numberCell(row.fulfillment, formatInteger),
    numberCell(row.department, formatInteger),
    numberCell(row.penalty, formatInteger),
  ];
}

function balanceCells(row) {
  return [
    numberCell(row.returns, formatUnits),
    numberCell(row.fulfillmentMargin, formatRate, 'rate'),
    numberCell(row.departmentMargin, formatRate, 'rate'),
    workbook.hasOtherFees ? numberCell(row.otherFees, formatInteger) : element('td'),
  ];
}

function modelRow(row, index) {
  const tr = element('tr');
  const model = element('th', row.model);
  model.scope = 'row';
  const explanation = element('td', '', 'note');
  if (row.penalty || row.penaltyNote) {
    const input = element('input');
    const key = noteKey(row);
    input.value = noteText(row);
    input.placeholder = '补录原因';
    input.setAttribute('aria-label', `${row.model}扣罚说明`);
    input.addEventListener('input', () => notes.set(key, input.value));
    explanation.append(input);
  }
  tr.append(
    element('td', index === 0 ? report.platform : ''),
    model,
    ...summaryCells(row),
    explanation,
    element('td', dailyReason(row), 'loss'),
    ...balanceCells(row),
  );
  if (manualReason(row)) {
    tr.cells[8].classList.add('annotated');
    tr.cells[8].title = '人工批注，点击分析查看源表金额';
  }
  if (row.daily.penalty) explanation.title = '本地日报批注，可编辑';
  return tr;
}

function totalsRow(total) {
  const tr = element('tr');
  const title = element('th', '总计');
  title.colSpan = 2;
  title.scope = 'row';
  const fees = `操作费+耗材费收取${total.warehouse.toFixed(2)}，物流费${total.logistics.toFixed(2)}`;
  tr.append(title, ...summaryCells(total), element('td'), element('td', fees, 'loss'), ...balanceCells(total));
  return tr;
}

function renderMetrics(total) {
  const rate = value => value === null ? '—' : formatRate.format(value);
  const values = [
    ['净销量', `${formatUnits.format(total.units)} 件`, `退货 ${formatUnits.format(total.returns)} 件`],
    ['销售额', formatMoney.format(total.sales), '元'],
    ['履约毛利', formatMoney.format(total.fulfillment), `毛利率 ${rate(total.fulfillmentMargin)}`],
    ['部门毛利', formatMoney.format(total.department), `毛利率 ${rate(total.departmentMargin)}`],
    ['平台扣罚', formatMoney.format(total.penalty), '元'],
    ['物流费用', formatMoney.format(total.logistics), `其中操作费+耗材费 ${formatMoney.format(total.warehouse)} 元`],
  ];
  $('metrics').replaceChildren(...values.map(([label, value, detail]) => {
    const card = element('div', '', 'metric');
    card.append(element('span', label), element('strong', value, value.startsWith('-') ? 'negative' : ''), element('small', detail));
    return card;
  }));
}

function renderInsights() {
  const { rows, total } = report;
  const insights = [];
  const topSales = [...rows].sort((a, b) => b.sales - a.sales)[0];
  if (topSales?.sales > 0 && total.sales > 0) {
    insights.push(`销售额最高的是 ${topSales.model}，为 ${formatMoney.format(topSales.sales)} 元，占净销售额 ${formatRate.format(topSales.sales / total.sales)}。`);
  }
  const losses = rows.filter(row => row.loss);
  if (losses.length) {
    const worst = [...losses].sort((a, b) => a.fulfillment - b.fulfillment)[0];
    insights.push(`${losses.length} 个型号的履约或部门毛利按元显示为负。履约毛利最低的是 ${worst.model}，为 ${formatMoney.format(worst.fulfillment)} 元。`);
    if (losses.some(row => dailyReason(row).includes('资金利息调整'))) {
      insights.push('标为「资金利息调整」的亏损型号存在该类调整记录，可结合销售、退货及费用明细继续核查。');
    }
  } else {
    insights.push('当前筛选范围内，型号的履约和部门毛利按元显示均未出现负值。');
  }
  const penalized = rows.filter(row => row.penalty < 0);
  if (penalized.length) {
    insights.push(`${penalized.length} 个型号发生净扣罚。型号汇总表中可补录账单的具体原因。`);
  }
  $('insights').replaceChildren(...insights.map(line => element('li', line)));
}

function render() {
  report = workbook.reports.find(item => item.owner === $('owner').value && item.platform === $('platform').value);
  $('scope').textContent = `${report.rows.length} 个型号 · ${report.sourceRows} 条明细`;
  refreshAnalysis();
  $('total').replaceChildren(totalsRow(report.total));
  renderMetrics(report.total);
  renderInsights();
}

$('owner').addEventListener('change', () => { setPlatforms($('platform').value); render(); });
$('platform').addEventListener('change', render);

function csvField(value) {
  if (typeof value === 'number') return String(value);
  let text = String(value ?? '');
  if (/^\s*[=+\-@]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function csvAmounts(row) {
  return [row.units, row.sales, row.fulfillment, row.department, row.penalty];
}

function csvBalances(row) {
  const rate = value => value === null ? '' : `${(100 * value).toFixed(4)}%`;
  return [row.returns, rate(row.fulfillmentMargin), rate(row.departmentMargin), workbook.hasOtherFees ? row.otherFees : ''];
}

$('export').addEventListener('click', () => {
  const total = report.total;
  const data = [
    ['四级经营者', '平台', '型号', '销量', '销售额', '履约毛利', '部门毛利', '扣罚金额', '说明', '亏损分析', '退货', '履约毛利率', '部门毛利率', '其他费用', '操作费+耗材费（仓储服务费）', '物流费用','自动确认','关联线索','主要原因','次要原因','人工原因','净进销差额','已验证负向进销金额','口径','归因状态','履约未解释差额','部门未解释差额','部门已核对项目（有符号元）','日报自动分析','正向进销毛利','正向履约毛利','退货履约毛利','资金利息调整履约毛利','调拨调整履约毛利','扣罚调整履约毛利'],
    ...report.rows.map(row => [
      report.owner, report.platform, row.model, ...csvAmounts(row), noteText(row), dailyReason(row), ...csvBalances(row), row.warehouse, row.logistics, JSON.stringify(row.lossAnalysis.confirmed),JSON.stringify(row.lossAnalysis.clues),row.loss?row.lossAnalysis.main:'',JSON.stringify(row.lossAnalysis.secondary),manualReason(row),row.lossAnalysis.trade,row.lossAnalysis.trade<0?row.lossAnalysis.trade:null,'进销差额',row.lossAnalysis.status,row.lossAnalysis.fulfillmentGap,row.lossAnalysis.departmentGap,JSON.stringify(row.lossAnalysis.departmentLedger.parts.map(p=>[p.label,p.amount])),
      row.daily.summary, row.daily.breakdown.find(group => group.key === 'sale')?.trade,
      ...['sale','reverse','interest','transfer','penalty'].map(key => row.daily.breakdown.find(group => group.key === key)?.fulfillment)
    ]),
    [report.owner, report.platform, '总计', ...csvAmounts(total), '', '', ...csvBalances(total), total.warehouse, total.logistics,...Array(19).fill('')],
  ];
  const csv = new Blob(['\uFEFF', data.map(row => row.map(csvField).join(',')).join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(csv);
  const download = element('a');
  download.href = url;
  download.download = `经营汇总_${report.owner}_${report.platform}.csv`.replace(/[<>:"/\\|?*]/g, '_');
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
