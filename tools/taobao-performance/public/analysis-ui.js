const labels=['平台','型号','销量','销售额','履约毛利','部门毛利','扣罚金额','说明','亏损分析','退货','履约毛利率','部门毛利率','其他费用'];
const gridReset=attachGrid($('models').closest('table'),$('model-copy'),labels);
const detailReset=attachGrid($('loss-lines').closest('table'),$('loss-copy'),['指标','金额（元）']);
const manual=new Map();
let activeModel=null, orderList=[];
const cash=v=>v==null?'待核查':formatMoney.format(v);
function displayModels(){
  gridReset();
  const query=$('model-search').value.trim().toLowerCase(),filter=$('loss-filter').value,sort=$('model-sort').value;
  const visible=report.rows.filter(row=>row.model.toLowerCase().includes(query)&&(!filter||(filter==='loss'?row.loss:row.loss&&[row.lossAnalysis.main,...row.lossAnalysis.confirmed,...row.lossAnalysis.clues].includes(filter))));
  if(sort)visible.sort((a,b)=>sort==='sales'?b.sales-a.sales:a.fulfillment-b.fulfillment);
  $('models').replaceChildren(...visible.map((row,index)=>{
    const tr=modelRow(row,index),a=row.lossAnalysis;
    const values=[report.platform,row.model,row.units,row.sales,row.fulfillment,row.department,row.penalty,noteText(row),row.loss,row.returns,row.fulfillmentMargin,row.departmentMargin,workbook.hasOtherFees?row.otherFees:null];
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
  const counts=new Map();for(const r of losses){for(const tag of new Set([...r.lossAnalysis.confirmed,...r.lossAnalysis.clues,r.lossAnalysis.main]))counts.set(tag,(counts.get(tag)||0)+1)}
  const prev=$('loss-filter').value;$('loss-filter').replaceChildren(new Option('全部型号',''),new Option('亏损型号','loss'),...[...counts.keys()].map(k=>new Option(k,k)));if([...$('loss-filter').options].some(o=>o.value===prev))$('loss-filter').value=prev;
  bars('rank-sales',report.rows.map(r=>[r.model,r.sales]).sort((a,b)=>b[1]-a[1]),cash);
  bars('rank-margin',report.rows.filter(r=>r.fulfillmentMargin!==null).map(r=>[r.model,r.fulfillmentMargin]).sort((a,b)=>b[1]-a[1]),v=>formatRate.format(v));
  bars('rank-loss',negative.map(r=>[r.model,r.fulfillment]).sort((a,b)=>a[1]-b[1]),cash);
  bars('rank-reason',[...counts],v=>v+' 个');displayModels();
}
function openAnalysis(row){
  activeModel=row;detailReset();const a=row.lossAnalysis;$('detail-title').textContent=row.model;
  $('evidence').textContent=a.status+' · 成本可比 '+a.covered+'/'+a.rows+' 行。自动结论：'+[...a.confirmed,a.main].join('、')+'。关联线索：'+(a.clues.join('、')||'无')+'。履约费用链待核查。部门负向项目按金额排序，不能解读为净亏损分摊。';
  const lines=[['履约毛利',row.fulfillment],['部门毛利',row.department],['已覆盖行销售额',a.comparableSales],['已覆盖行商品成本',a.comparableCost],['净进销差额',a.trade],['履约未解释差额（源毛利－净进销差额）',a.fulfillmentGap],...a.departmentLedger.parts.filter(p=>p.key!=='trade').map(p=>['部门已核对项目 · '+p.label,p.amount]),['部门已覆盖项目合计',a.departmentLedger.calculated],['部门未解释差额（源毛利－已覆盖项目合计）',a.departmentGap]];
  $('loss-lines').replaceChildren(...lines.map(([label,v])=>{const tr=element('tr'),td=element('td',cash(v));td.dataset.raw=v??'';td.dataset.number='';tr.append(element('th',label),td);return tr}));
  const waterfall=$('waterfall');waterfall.replaceChildren();
  if(a.departmentLedger.complete){let balance=0;for(const part of a.departmentLedger.parts){balance+=part.amount;waterfall.append(element('li',part.label+' '+cash(part.amount)+' → 累计 '+cash(balance)+' 元'))}}
  $('manual').value=manual.get(noteKey(row))||'';$('order-issues').textContent=Object.entries(a.issues).map(([k,n])=>k+' '+n+' 行').join(' · ');
  $('order-filter').value='confirmed';renderOrders();$('detail').showModal();
}
function renderOrders(){
  const list=activeModel.lossAnalysis.orders,filter=$('order-filter').value;
  orderList=list.filter(o=>!filter||(filter==='confirmed'?o.reasons.length>0:o.reasons.includes(filter)));
  $('order-summary').textContent='该型号期内已关联且确认亏损 '+list.filter(o=>o.reasons.length).length+' 个订单，当前显示 '+orderList.length+' 个。仅含可核实的原始文本订单号。';
  $('orders').replaceChildren(...orderList.map(o=>{const tr=element('tr'),check=element('input');check.type='checkbox';check.ariaLabel='选择订单 '+o.id;const td=element('td');td.append(check);const copy=element('button','复制单号');copy.onclick=()=>copyIds([o.id]);const action=element('td');action.append(copy);tr.append(td,element('td',o.id),element('td',o.reasons.join('、')||o.status),element('td',cash(o.trade)),element('td',cash(o.fulfillment)),element('td',cash(o.department)),element('td',o.refs.join(', ')),action);return tr}));
}
async function copyIds(ids){if(!ids.length){$('copy-status').textContent='没有选择订单';return}try{await navigator.clipboard.writeText([...new Set(ids)].join('\n'));$('copy-status').textContent='已复制 '+ids.length+' 个订单号'}catch{$('copy-status').textContent='写入失败，请选择单号后复制'}}
$('manual').oninput=e=>manual.set(noteKey(activeModel),e.target.value);
$('reset-manual').onclick=()=>{manual.delete(noteKey(activeModel));$('manual').value=''};
$('order-filter').onchange=renderOrders;
$('copy-all').onclick=()=>copyIds(orderList.map(o=>o.id));$('copy-some').onclick=()=>copyIds(orderList.filter((o,i)=>$('orders').rows[i].querySelector('input').checked).map(o=>o.id));
$('close-detail').onclick=()=>$('detail').close();
for(const id of ['model-search','model-sort','loss-filter'])$(id).addEventListener('input',displayModels);

$('model-width').oninput=e=>document.documentElement.style.setProperty('--model-width',e.target.value+'px');
