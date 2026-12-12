const labels=['平台','型号','销量','销售额','履约毛利','部门毛利','扣罚金额','说明','亏损分析','退货','履约毛利率','部门毛利率','其他费用'];
const gridReset=attachGrid($('models').closest('table'),$('model-copy'),labels);
const detailReset=attachGrid($('loss-lines').closest('table'),$('loss-copy'),['指标','金额（元）']);
const manual=new Map();
let activeModel=null, orderList=[];
const cash=v=>v==null?'待核查':formatMoney.format(v);
function reasonTags(row) {
  const tags = dailyReason(row).split('+').map(tag => tag.trim()).filter(Boolean);
  if (row.loss) tags.push(...row.lossAnalysis.confirmed, ...row.lossAnalysis.clues, row.lossAnalysis.main);
  return new Set(tags);
}

function displayModels(){
  gridReset();
  const query=$('model-search').value.trim().toLowerCase(),filter=$('loss-filter').value,sort=$('model-sort').value;
  const visible=report.rows.filter(row=>row.model.toLowerCase().includes(query)&&(!filter||(filter==='loss'?row.loss:reasonTags(row).has(filter))));
  if(sort)visible.sort((a,b)=>sort==='sales'?b.sales-a.sales:a.fulfillment-b.fulfillment);
  $('models').replaceChildren(...visible.map((row,index)=>{
    const tr=modelRow(row,index);
    const values=[report.platform,row.model,row.units,row.sales,row.fulfillment,row.department,row.penalty,noteText(row),dailyReason(row),row.returns,row.fulfillmentMargin,row.departmentMargin,workbook.hasOtherFees?row.otherFees:null];
    values.forEach((v,i)=>{tr.cells[i].dataset.raw=v??'';if(typeof v==='number')tr.cells[i].dataset.number=''});
    const button=element('button','分析','model-link');button.onclick=()=>openAnalysis(row);tr.cells[1].append(button);return tr;
  }));
  $('table-count').textContent='当前显示 '+visible.length+' / '+report.rows.length+' 个型号。总计、图表和 CSV 使用经营者及平台全量范围。';
}
function bars(target,entries,format){
  const box=$(target);box.replaceChildren();const max=Math.max(1,...entries.map(r=>Math.abs(r[1])));
  for(const [model,value] of entries){const line=element('div','','bar-line'),bar=document.createElement('meter');bar.min=0;bar.max=max;bar.value=Math.abs(value);line.append(element('span',model),bar,element('b',format(value),value<0?'negative':''));box.append(line)}
  if(!entries.length)box.textContent='当前范围无可显示数据';
}
function refreshAnalysis(){
  const losses=report.rows.filter(r=>r.loss),negative=report.rows.filter(r=>r.fulfillment<=-0.5);
  $('loss-kpi').textContent='亏损型号 '+losses.length+' 个 · 按元显示为负的履约毛利合计 '+cash(negative.reduce((s,r)=>s+r.fulfillment,0))+' 元';
  const counts = new Map();
  for (const row of losses) {
    for (const tag of reasonTags(row)) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  const filterTags = new Set(report.rows.flatMap(row => [...reasonTags(row)]));
  const prev=$('loss-filter').value;$('loss-filter').replaceChildren(new Option('全部型号',''),new Option('亏损型号','loss'),...[...filterTags].map(k=>new Option(k,k)));if([...$('loss-filter').options].some(o=>o.value===prev))$('loss-filter').value=prev;
  bars('rank-sales',report.rows.map(r=>[r.model,r.sales]).sort((a,b)=>b[1]-a[1]),cash);
  bars('rank-margin',report.rows.filter(r=>r.fulfillmentMargin!==null).map(r=>[r.model,r.fulfillmentMargin]).sort((a,b)=>b[1]-a[1]),v=>formatRate.format(v));
  bars('rank-loss',negative.map(r=>[r.model,r.fulfillment]).sort((a,b)=>a[1]-b[1]),cash);
  bars('rank-reason',[...counts],v=>v+' 个');displayModels();
}
function drawWaterfall(ledger){
 const svgNS='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(svgNS,'svg');
 const entries=ledger.parts.filter(p=>p.amount!==0);let cumulative=0;
 const points=entries.map(p=>{const start=cumulative;cumulative=Math.round((cumulative+p.amount)*100)/100;return {...p,start,end:cumulative}});
 const low=Math.min(0,...points.map(p=>p.end)),high=Math.max(0,...points.map(p=>p.end)),x=v=>150+360*(v-low)/(high-low||1);
 svg.setAttribute('viewBox','0 0 720 '+Math.max(32,points.length*28));svg.setAttribute('role','img');svg.setAttribute('aria-label','部门毛利逐项调节，金额单位元');
 function add(tag,attrs,text){const n=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text)n.textContent=text;svg.append(n)}
 points.forEach((p,i)=>{const y=i*28;add('text',{x:0,y:y+18,fill:'currentColor'},p.label);
 add('rect',{x:Math.min(x(p.start),x(p.end)),y:y+4,width:Math.max(1,Math.abs(x(p.end)-x(p.start))),height:16,fill:p.amount<0?'#b42318':'#217346'});
 add('text',{x:520,y:y+18,fill:'currentColor'},(p.amount>0?'+':'')+cash(p.amount)+' → '+cash(p.end));});
 return svg;
}
function renderDaily(row) {
  const summary = row.daily.summary || '未触发按元亏损条件';
  const note = manualReason(row);
  const parts = ['日报自动分析：' + summary];
  if (note) parts.push('人工批注：' + note);
  const reverse = row.daily.breakdown.find(group => group.key === 'reverse');
  if (note.includes('退货亏损') && reverse?.fulfillment > 0) {
    parts.push('退货行履约毛利为正，批注仅沿用原日报分类');
  }
  if (row.daily.penalty && !notes.has(noteKey(row))) parts.push('扣罚批注：' + row.daily.penalty);
  $('daily-summary').textContent = parts.join(' · ');

  const table = element('table');
  const head = table.createTHead().insertRow();
  for (const label of ['明细类型', '行数', '进销毛利', '履约毛利', '部门毛利']) {
    head.append(element('th', label));
  }
  const body = table.createTBody();
  for (const group of row.daily.breakdown) {
    const line = body.insertRow();
    line.append(element('th', group.label), numberCell(group.count, formatUnits));
    for (const metric of ['trade', 'fulfillment', 'department']) {
      line.append(numberCell(group[metric], formatMoney));
    }
  }
  const total = table.createTFoot().insertRow();
  total.append(element('th','型号合计'), numberCell(row.lossAnalysis.rows,formatUnits),
    numberCell(row.lossAnalysis.trade,formatMoney), numberCell(row.fulfillment,formatMoney), numberCell(row.department,formatMoney));
  $('daily-breakdown').replaceChildren(table);
}

function openAnalysis(row){
  activeModel=row;detailReset();const a=row.lossAnalysis;$('detail-title').textContent=row.model;
  renderDaily(row);
  $('evidence').textContent=a.status+' · 成本可比 '+a.covered+'/'+a.rows+' 行。自动结论：'+[...a.confirmed,a.main].join('、')+'。关联线索：'+(a.clues.join('、')||'无')+'。履约费用链待核查。部门负向项目按金额排序，不能解读为净亏损分摊。';
  const ledger=a.departmentLedger;
  if(ledger.complete && row.department<=-0.5){
    const impacts=ledger.parts.filter(p=>p.amount<0).sort((x,y)=>x.amount-y.amount);
    $('evidence').textContent+=' 部门负向影响：'+impacts.map(p=>p.label+' '+cash(p.amount)+' 元').join('、')+'。';
  }
  if(ledger.secondary.length)$('evidence').textContent+=' 次因：'+ledger.secondary.join('、')+'。';
  if(ledger.combined)$('evidence').textContent+=' 存在多项已核对的负向影响。';
  if(ledger.missing.length)$('evidence').textContent+=' 缺少字段或数值：'+ledger.missing.join('、')+'。';
  if(ledger.failed.length)$('evidence').textContent+=' 未通过的核对环节：'+ledger.failed.join('、')+'。';
  const lines=[['履约毛利',row.fulfillment],['部门毛利',row.department],['已覆盖行销售额',a.comparableSales],['已覆盖行商品成本',a.comparableCost],['净进销差额',a.trade],['履约未解释差额（源毛利－净进销差额）',a.fulfillmentGap],...a.departmentLedger.parts.filter(p=>p.key!=='trade').map(p=>['部门已核对项目 · '+p.label,p.amount]),['部门已覆盖项目合计',a.departmentLedger.calculated],['部门未解释差额（源毛利－已覆盖项目合计）',a.departmentGap]];
  $('loss-lines').replaceChildren(...lines.map(([label,v])=>{const tr=element('tr'),td=element('td',cash(v));td.dataset.raw=v??'';td.dataset.number='';tr.append(element('th',label),td);return tr}));
  const waterfall=$('waterfall');waterfall.replaceChildren();
  if(a.departmentLedger.complete)waterfall.append(drawWaterfall(a.departmentLedger));else waterfall.textContent='部门毛利尚未完整调节，请查看上表的已覆盖项目和未解释差额。';
  $('copy-status').textContent='';$('manual').value=manualReason(row);$('order-issues').textContent=Object.entries(a.issues).map(([k,n])=>k+' '+n+' 行').join(' · ');
  $('order-filter').value='confirmed';renderOrders();$('detail').showModal();
}
function renderOrders(){
  const list=activeModel.lossAnalysis.orders,filter=$('order-filter').value;
  orderList=list.filter(o=>!filter||(filter==='confirmed'?o.reasons.length>0:o.reasons.includes(filter)));
  const confirmed=list.filter(o=>o.reasons.length).length;
  const unlinked=list.filter(o=>o.status==='仅逆向或调整线索').length;
  const withoutEvidence=list.length-confirmed-unlinked;
  $('order-summary').textContent='期内确认亏损 '+confirmed+' 单，未确认亏损 '+withoutEvidence+
    ' 单，仅逆向或调整 '+unlinked+' 单。当前显示 '+orderList.length+' 单。';
  if(activeModel.loss && !confirmed){
    $('order-summary').textContent+=' 该型号有亏损，当前明细无法确认具体亏损订单。';
  }
  $('orders').replaceChildren(...orderList.map(o=>{const tr=element('tr'),check=element('input');check.type='checkbox';check.ariaLabel='选择订单 '+o.id;const td=element('td');td.append(check);const copy=element('button','复制单号');copy.onclick=()=>copyIds([o.id]);const action=element('td');action.append(copy);tr.append(td,element('td',o.id),element('td',o.reasons.join('、')||o.status),element('td',cash(o.trade)),element('td',cash(o.fulfillment)),element('td',cash(o.department)),element('td',o.refs.join(', ')),action);return tr}));
}
async function copyIds(ids){if(!ids.length){$('copy-status').textContent='没有选择订单';return}try{await navigator.clipboard.writeText([...new Set(ids)].join('\n'));$('copy-status').textContent='已复制 '+ids.length+' 个订单号'}catch{$('copy-status').textContent='写入失败，请选择单号后复制'}}
function changeReason(value) {
  manual.set(noteKey(activeModel), value);
  renderDaily(activeModel);
}
$('manual').oninput=e=>changeReason(e.target.value);
$('reset-manual').onclick=()=>{ $('manual').value=''; changeReason(''); };
$('detail').addEventListener('close', () => {
  if (activeModel && manual.has(noteKey(activeModel))) refreshAnalysis();
});
$('order-filter').onchange=renderOrders;
$('copy-all').onclick=()=>copyIds(orderList.map(o=>o.id));$('copy-some').onclick=()=>copyIds(orderList.filter((o,i)=>$('orders').rows[i].querySelector('input').checked).map(o=>o.id));
$('close-detail').onclick=()=>$('detail').close();
for(const id of ['model-search','model-sort','loss-filter'])$(id).addEventListener('input',displayModels);

const modelTable=$('models').closest('table'),widthCols=document.createElement('colgroup');
for(const label of labels){widthCols.append(document.createElement('col'));$('width-column').add(new Option(label,String(widthCols.children.length-1)))}
modelTable.prepend(widthCols);$('width-column').value='1';
$('width-column').onchange=()=>{const i=Number($('width-column').value),cell=$('models').rows[0]?.cells[i];if(cell)$('model-width').value=String(Math.round(cell.getBoundingClientRect().width))};
$('model-width').oninput=e=>{const i=Number($('width-column').value),width=e.target.value+'px';widthCols.children[i].style.width=width;
 if(i===1)modelTable.style.setProperty('--model-width',width);if(i===0)modelTable.style.setProperty('--platform-width',width);};
new ResizeObserver(()=>modelTable.style.setProperty('--platform-offset',modelTable.tHead.rows[0].cells[0].getBoundingClientRect().width+'px')).observe(modelTable.tHead.rows[0].cells[0]);
$('clear-session').onclick=()=>{if(!confirm('清空本次工作簿和未导出的补录内容？'))return;
 workbook=report=activeModel=null;orderList=[];manual.clear();notes.clear();gridReset();detailReset();upload.reset();
 for(const id of ['orders','loss-lines','models','total','metrics','insights','rank-sales','rank-loss','rank-margin','rank-reason','owner','platform','evidence','order-summary','order-issues','scope','detail-title','table-count','loss-kpi','daily-summary','daily-breakdown','waterfall','copy-status'])$(id).replaceChildren();
 $('file-name').textContent='未选择文件';$('manual').value='';$('results').hidden=true;setMessage('本次数据已清空。');};
