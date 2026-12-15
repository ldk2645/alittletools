import {build,combine,overlap,shift,short,uniq,fmt,amount,show,signed,rate,percent,insights} from './model.js';
import {draw,dispose,zoomChart} from './charts.js';

const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.2 2.75Q12 12 12 14M12 17h.01',
  add:'M12 5v14M5 12h14',folder:'M3 5h7l2 3h9v12H3zM3 11h18',close:'M6 6l12 12M6 18 18 6',
  upload:'M12 16V3M7 8l5-5 5 5M4 15v6h16v-6',download:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  date:'M3 5h18v16H3zM8 3v4M16 3v4M3 10h18M8 15h2m4 0h2',chart:'M3 3v18h18M6 15l5-5 4 3 6-8',
  bars:'M3 21h18M6 17v-6M12 17V4M18 17V8',box:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M8 5l9 5',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  filter:'M3 4h18l-7 9v6l-4 2v-8z',down:'M6 9l6 6 6-6',copy:'M8 8h13v13H8zM3 15V3h12',
  insight:'M3 14l6-2 2-6 2 6 6 2-6 2-2 6-2-6zM19 2v6M16 5h6'
};
for(const i of document.querySelectorAll('i[data-icon]')){
  i.innerHTML='<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[i.dataset.icon]+'"/></svg>';
}
let files=[],groups=[],dates=[],view,filter,busy=false,timer;
let sortKey='s',order=-1,tableRows=[];
const defaults=()=>({dim:'spu',products:[],metric:'s',type:'line',series:'top',rank:'size',compare:'edge',owner:'',platform:'',shop:''});
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3600);
}
function close(){dispose('zoomPlot');$('modal').close();$('content').replaceChildren()}
function modal(title,html,buttons=[],wide=false){
  dispose('zoomPlot');
  $('modal').classList.toggle('wide',wide);
  $('heading').textContent=title;
  $('content').innerHTML=html;
  $('foot').replaceChildren();
  for(const [name,handler,css] of buttons){
    const b=document.createElement('button');
    b.className=css||'';b.textContent=name;b.onclick=handler;
    $('foot').append(b);
  }
  $('foot').hidden=!buttons.length;
  if(!$('modal').open)$('modal').showModal();
  $('content').scrollTop=0;
}
$('close').onclick=close;
$('modal').oncancel=()=>{dispose('zoomPlot')};
$('loading').oncancel=e=>e.preventDefault();
function ask(title,html,yes,field=false){
  return new Promise(resolve=>{
    let value=null;
    modal(title,html,[['跳过此文件',close], [yes,()=>{value=field?$('password').value:true;close()},'primary']]);
    $('modal').addEventListener('close',()=>resolve(value),{once:true});
    if(field){$('password').focus();$('password').onkeydown=e=>{if(e.key==='Enter')$('foot').lastChild.click()}}
  });
}
function updateOptions(id,options,placeholder,preferred=''){
  $(id).replaceChildren(new Option(placeholder,''));
  for(const item of options)$(id).add(new Option(item,item));
  $(id).value=options.includes(preferred)?preferred:'';
  filter[id]=$(id).value;
}
function scopes(reset=false){
  const owners=uniq(groups.map(g=>g.owner));
  updateOptions('owner',owners,'全部经营者',reset?(owners.length===1?owners[0]:''):filter.owner);
  const mine=groups.filter(g=>!filter.owner||g.owner===filter.owner);
  const platforms=uniq(mine.map(g=>g.platform));
  updateOptions('platform',platforms,'全部平台',reset&&!orders()?['淘宝天猫','淘宝'].find(p=>platforms.includes(p)):filter.platform);
  updateOptions('shop',uniq(mine.filter(g=>!filter.platform||g.platform===filter.platform).map(g=>g.shop)),'全部店铺',filter.shop);
}
const orders=()=>!!files[0]?.orders;
const wording=s=>orders()?s.replaceAll('净销售额','商品金额').replaceAll('净销量','订单销量').replaceAll('正向均价','商品均价') : s;
function skips(f){return Object.entries(f.skipped||{}).map(([k,n])=>k+' '+n+' 行').join('、')}
function resetData(full=true){
  $('owner').parentElement.hidden=orders();
  $('owner').parentElement.parentElement.classList.toggle('orders',orders());
  columns=orders()?allColumns.filter(([k])=>!['returns','profit','dp'].includes(k)):allColumns;
  dayColumns=orders()?allDay.filter(([k])=>['q','s','avg','lines'].includes(k)).map(([k,h])=>[k,wording(h)]):allDay;
  groups=combine(files);
  dates=uniq(groups.map(g=>g.date));
  $('board').hidden=!groups.length;$('start').hidden=!!groups.length;
  for(const id of ['files','export','add'])$(id).hidden=!groups.length;
  $('count').textContent='文件管理 ('+files.length+')';
  if(!groups.length){
    dispose('trend');dispose('ranking');view=filter=null;tableRows=[];return;
  }
  if(full)filter=defaults();filter.orders=orders();
  filter.products=[];
  scopes(full);
  for(const id of ['from','to']){$(id).min=dates[0];$(id).max=dates.at(-1)}
  $('from').value=dates[0];$('to').value=dates.at(-1);
  $('query').value='';
  sortKey='s';order=-1;
  render();
}
async function read(file,password,index,total){
  $('progress').textContent='正在读取第 '+index+' / '+total+' 份工作簿';
  $('progressFile').textContent=file.name;$('loading').showModal();
  try{
    const res=await fetch('/api/import',{method:'POST',body:file,headers:{
      'X-Workbench-Token':document.querySelector('meta[name=session]').content,'X-Password':encodeURIComponent(password)
    }});
    return await res.json();
  }finally{$('loading').close()}
}
async function upload(list){
  if(busy||!list.length)return;
  busy=true;
  const issues=[];let added=0,dupes=0;
  try{
    for(const [i,file] of list.entries()){
      try{
        if(!/\.xlsx$/i.test(file.name)||file.name.startsWith('~$'))throw Error('请选择原始 .xlsx 文件。');
        if(file.size>41943040)throw Error('单个文件不能超过 40 MB。');
        let pwd=file.name.match(/(\d{6})\.xlsx$/i)?.[1]||'';
        let result=await read(file,pwd,i+1,list.length);
        while(result.password){
          pwd=await ask('输入工作簿密码','<p>'+esc(file.name)+'</p><p>'+esc(result.error)+'</p><input id="password" autocomplete="off" type="password" placeholder="打开密码">','重新读取',true);
          if(!pwd)break;
          result=await read(file,pwd,i+1,list.length);
        }
        if(result.password){issues.push(file.name+' 已跳过。');continue}
        if(result.error)throw Error(result.error);
        if(files.length&&orders()!==result.orders)throw Error('订单与绩效口径不同，不能叠加。请在文件管理中清空后单独导入。');
        const existing=combine(files);
        const {conflicts,repeated}=overlap(existing,result.groups);
        if(conflicts.length){
          const detail=conflicts.slice(0,6).map(g=>[g.date,g.owner,g.platform,g.shop].map(esc).join(' / ')).join('<br>');
          const ok=await ask('发现重叠数据','<p>'+esc(file.name)+'</p><p>下列范围与已导入数据有重叠，且汇总结果不同。继续将用新文件替换这 '+conflicts.length+' 个范围的整组记录，其他日期和店铺保留。请确认新表在相应范围内完整。</p><p class="warn">'+detail+(conflicts.length>6?'<br>…':'')+'</p>','采用新文件');
          if(!ok){issues.push(file.name+' 因范围重叠已跳过。');continue}
        }
        if(repeated.length===result.groups.length){dupes++;continue}
        if(repeated.length)issues.push(file.name+' 重复的 '+repeated.length+' 个范围只计一次。');
        files.push({...result,name:file.name});added++;
        for(const msg of result.warnings)issues.push(file.name+' '+msg);
      }catch(e){issues.push(file.name+' '+(e.message==='Failed to fetch'?'读取失败，请检查本机服务。':e.message))}
    }
    if(added)resetData(!filter);
    const summary='已添加 '+added+' 份文件'+(dupes?'，跳过 '+dupes+' 份重复数据':'');
    if(issues.length)modal('导入结果','<p>'+summary+'</p>'+issues.map(x=>'<p class="warn">'+esc(x)+'</p>').join(''),[['知道了',close,'primary']]);
    else toast(summary);
  }finally{busy=false}
}
document.querySelectorAll('.pick').forEach(b=>b.onclick=()=>$('input').click());
$('input').onchange=()=>{const list=[...$('input').files];$('input').value='';upload(list)};
document.ondragover=e=>{e.preventDefault();if(!busy&&!$('modal').open)$('drag').hidden=false};
document.ondragleave=e=>{if(!e.relatedTarget)$('drag').hidden=true};
document.ondrop=e=>{e.preventDefault();$('drag').hidden=true;if(!$('modal').open)upload([...e.dataTransfer.files])};
$('files').onclick=()=>{
  const active=new Set(groups);
  const html=files.map((f,i)=>{
    const ds=uniq(f.groups.map(g=>g.date)),used=f.groups.filter(g=>active.has(g)).reduce((a,g)=>a+g.count,0);
    return '<div class="item"><div>'+esc(f.name)+'<small>'+ds[0]+(ds.length>1?' 至 '+ds.at(-1):'')+'　生效 '+fmt(used)+' / '+fmt(f.count)+' 行</small>'+[...f.warnings,skips(f)].filter(Boolean).map(w=>'<small>'+esc(w)+'</small>').join('')+'</div><button class="plain danger" data-remove="'+i+'">移除</button></div>';
  }).join('');
  modal('已导入的工作簿','<p>共 '+dates.length+' 个日期，'+fmt(groups.reduce((n,g)=>n+g.count,0))+' 行生效。同一日期、经营者、平台和店铺仅取最近接受的一份。移除后自动恢复之前的同范围数据，原文件不受影响。</p>'+html,[
    ['清空本次数据',()=>modal('清空本次数据','<p>移除本次导入的所有数据，保留磁盘上的源文件。</p>',[['取消',close],['清空',()=>{files=[];close();resetData()},'danger']]),'danger'],
    ['完成',close,'primary']
  ]);
  $('content').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.remove,1);close();resetData(false)});
};
$('help').onclick=()=>modal('统计口径',[
  ['订单表','按付款日期、平台站点、店铺名称统计数量和商品金额。排除取消、异常、未付款、赠品及未识别状态。商品金额与订单实付可能不同，不计算退货或毛利。多文件应按整日整店导出，避免拆分同店同日订单。'],
  ['绩效表的商品与日期','按表内“日期”统计。SPU 按商品名称合并，SKU 按编码合并，规格用于识别。商品名称相近、编码不同的记录不会合成一个 SKU。'],
  ['销量与销售额','净销量取“销量”，净销售额取“销售额(元)”，保留正负号，含逆向订单和调整。退货件数取逆向订单销量绝对值之和。正向均价为正向销售额除以正向件数。部门毛利取管报口径“部门毛利”。'],
  ['日期对比','首尾两日只比较区间的第一天与最后一天。选择单日时自动对比上一自然日。上一等长周期将整段日期与紧邻的前一段等长日期比较。区间累计包括首尾。基期非正数时不计算涨跌幅。'],
  ['缺数与覆盖','筛选范围内某天没有任何记录，视为未覆盖，图中留空。当天有记录但某商品未出现时，该商品按零计，明细标为无记录。合计只覆盖已导入的数据，请确认各日期的报表范围一致。'],
  ['销售额拆解','销量影响为正向销量差乘基期正向均价。均价及结构影响为正向均价差乘本期正向销量，可能包含不同规格占比变化。退货影响取逆向销售额差，剩余差额列为其他调整。各项独立四舍五入。'],
  ['核查建议','分析按数据自动生成。活动、库存、流量、支付转化和具体亏损原因需要另查后台或账单。相同日期、四级经营者、平台和店铺的重叠记录按整组处理，不会直接累加。'],
  ['本机处理','支持普通和 Agile 加密 .xlsx。文件及密码仅在本机处理，刷新或退出后需重新导入。不同窗口独立分析，请先导出需要保留的结果。']
].map(([h,p])=>'<h3>'+h+'</h3><p>'+p+'</p>').join(''),[['明白了',close,'primary']]);
function clearProduct(){
  filter.products=[];$('query').value='';
}
for(const id of ['owner','platform','shop']){
  $(id).onchange=()=>{
    filter[id]=$(id).value;
    if(id==='owner')filter.platform='';
    if(id!=='shop')filter.shop='';
    scopes();clearProduct();render();
  };
}
$('reset').onclick=()=>resetData();
$('quick').onchange=()=>{
  const q=$('quick').value;
  if(!q)return;
  const start=q==='all'?dates[0]:shift(dates.at(-1),1-Number(q));
  $('from').value=start<dates[0]?dates[0]:start;$('to').value=dates.at(-1);
  $('quick').value='';render();
};
for(const id of ['from','to'])$(id).onchange=()=>render();
for(const id of ['series','rank','compare'])$(id).onchange=()=>{filter[id]=$(id).value;render()};
const buttons={dimension:'dim',metric:'metric',chartType:'type'};
for(const [id,k] of Object.entries(buttons))for(const b of $(id).children)b.onclick=()=>{
  if(filter[k]===b.dataset.v)return;
  if(k==='dim')clearProduct();
  filter[k]=b.dataset.v;
  if(k==='metric')sortKey=filter.metric;
  render();
};
$('choose').onclick=()=>{
  if(!view)return;
  const selection=new Set(filter.products);
  const list=view.products;
  const dim=filter.dim;
  modal(dim==='sku'?'选择 SKU 规格':'选择 SPU 型号','<input id="find" type="search" placeholder="搜索商品名称、规格或编码" aria-label="搜索商品"><p id="selected"></p><div id="options"></div>',[
    ['全部商品',()=>{clearProduct();close();render()}],
    ['应用选择',()=>{filter.products=[...selection];$('query').value='';if(selection.size>3&&selection.size<=5)filter.series='top5';close();render()},'primary']
  ]);
  function sync(){
    $('selected').textContent=selection.size?'已选 '+selection.size+' 项，趋势图最多同时显示 5 款，明细包含全部所选商品。':'不勾选时显示全部商品。';
  }
  function options(){
    const search=$('find').value.trim().toLowerCase();
    $('options').innerHTML=list.map((p,i)=>p.search.includes(search)?'<label class="option"><input type="checkbox" data-index="'+i+'" '+(selection.has(p.key)?'checked':'')+'><div>'+esc(p.label)+'<small>'+esc([...p.codes].join('、'))+'</small></div></label>':'').join('')||'<p>没有匹配的商品。</p>';
  }
  $('options').onchange=e=>{
    const b=e.target,k=list[+b.dataset.index].key;
    if(b.checked)selection.add(k);else selection.delete(k);
    sync();
  };
  $('find').oninput=options;options();sync();$('find').focus();
};
$('unselect').onclick=()=>{clearProduct();render()};

const shade=n=>n==null||!n?'':n>0?'up':'down';
const dimTitle=()=>filter.dim==='sku'?'SKU':'SPU';
const fullScope=()=>[filter.owner||'全部经营者',filter.platform||'全部平台',filter.shop||'全部店铺',dimTitle()].join(' / ');
const namesOfSelection=()=>view.products.filter(r=>filter.products.includes(r.key)).map(r=>r.label).join('、')||'全部商品';
let columns,dayColumns;
const allColumns=[['s','本期销售额'],['ps','基期销售额'],['ds','销售额变化'],['gs','销售额涨跌'],['q','本期销量'],['pq','基期销量'],['dq','销量变化'],['gq','销量涨跌'],['cs','累计销售额'],['cq','累计销量'],['returns','本期退货'],['avg','正向均价'],['profit','部门毛利'],['dp','毛利变化']];
function metric(v,k,title,note){
  const t=v.overall,main=t.now??t.cum,delta=t.delta[k],p=rate(t.now?.[k],t.prev?.[k]);
  const change=v.canCompare&&delta!=null?'<em class="'+shade(delta)+'">'+signed(delta,k)+'</em>'+(p!=null?'<span class="'+shade(p)+'">'+percent(p)+'</span>':'<span>基期非正</span>'):'<span>暂无可比数据</span>';
  return '<section class="kpi"><div><span>'+title+'</span><small>'+note+'</small></div><strong>'+show(main[k],k)+'</strong><div class="tags">'+change+'</div></section>';
}
function render(){
  filter.from=$('from').value;filter.to=$('to').value;
  $('compare').options[0].textContent=filter.from===filter.to?'较前一日':'首尾两日';
  for(const k of ['compare','series','rank'])$(k).value=filter[k];
  for(const [id,k] of Object.entries(buttons))for(const b of $(id).children){
    const on=filter[k]===b.dataset.v;
    b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));
  }
  $('scope').textContent='';$('alert').hidden=true;
  function invalid(msg){
    $('invalid').hidden=false;$('invalid').textContent=msg;$('result').hidden=true;$('export').disabled=true;
  }
  try{view=build(groups,filter)}
  catch(e){view=null;$('choose').disabled=true;return invalid(e.message)}
  const v=view;
  $('choose').disabled=false;
  $('choose').querySelector('span').textContent=filter.products.length>1?'已选 '+filter.products.length+' 款':namesOfSelection();
  $('unselect').hidden=!filter.products.length;
  if(!v.valid.length)return invalid('所选日期和经营范围内没有明细，请调整日期或筛选条件。');
  if(!v.rows.length)return invalid('所选商品没有记录，请重新选择商品。');
  $('invalid').hidden=true;$('result').hidden=false;$('export').disabled=false;
  const warnings=[];
  if(orders())warnings.push('订单表按付款日期统计商品金额，未扣售后退款，无毛利数据。当前文件共排除 '+files.reduce((n,f)=>n+Object.values(f.skipped).reduce((x,y)=>x+y,0),0)+' 行，原因见文件管理。');
  if(v.missing.length)warnings.push('缺少 '+v.missing.length+' 天记录（'+v.missing.slice(0,4).join('、')+(v.missing.length>4?' 等':'')+'），趋势留空，累计仅含有数据的日期。');
  if(!v.canNow)warnings.push('本期数据不完整，卡片显示区间内已覆盖日期合计，不计算涨跌。');
  else if(!v.canCompare)warnings.push('基期 '+v.base+' 缺少 '+v.baseMissing.length+' 天数据，暂不计算变化。');
  if(v.variableScope)warnings.push('各日有记录的经营者、平台或店铺不同，请核对覆盖范围。');
  if(filter.dim==='sku'&&v.rows.some(r=>r.names.size>1))warnings.push('部分编码对应多个商品名称，已按编码合并。');
  if(!v.canNow&&v.missing.length)warnings.push('商品明细中的本期值暂留空，请查看累计列。');
  $('alert').textContent=warnings.join(' ');$('alert').hidden=!warnings.length;
  $('scope').innerHTML=(v.canNow?'<b>'+v.current+'</b>'+(v.canCompare?' 较 '+v.base:''):'<b>已覆盖日合计</b>')+'　已覆盖 '+v.valid.length+' / '+v.dates.length+' 天';
  const t=v.overall.now??v.overall.cum;
  $('metrics').innerHTML=metric(v,'s','净销售额（元）','累计 '+amount(v.overall.cum.s))+
    metric(v,'q','净销量（件）','累计 '+fmt(v.overall.cum.q)+' 件')+
    metric(v,'avg','正向均价（元/件）','退货 '+fmt(t.returns)+' 件')+
    metric(v,'profit','部门毛利（元）','毛利率 '+(t.margin==null?'—':fmt(t.margin*100,1)+'%'));
  if(orders())$('metrics').innerHTML=metric(v,'s','商品金额（元）','累计 '+amount(v.overall.cum.s))+metric(v,'q','订单销量（件）','累计 '+fmt(v.overall.cum.q)+' 件')+metric(v,'avg','商品均价（元/件）','')+metric(v,'lines','商品明细行数','按行统计');
  $('insights').innerHTML=insights(v).map(r=>'<article><h3>'+esc(r.title)+'</h3><p>'+esc(r.body)+'</p></article>').join('');
  $('tablehint').textContent='本期 '+v.current+'　基期 '+v.base+'　累计 '+v.range+'　金额单位为元，数量单位为件。';
  renderTable();
  draw(v,detail);
}
function values(r){
  const a=r.now,b=r.prev,d=r.delta;
  return {s:a?.s,ps:b?.s,ds:d.s,gs:rate(a?.s,b?.s),q:a?.q,pq:b?.q,dq:d.q,gq:rate(a?.q,b?.q),cs:r.cum.s,cq:r.cum.q,returns:a?.returns,avg:a?.avg,profit:a?.profit,dp:d.profit};
}
function cell(x,k){
  const text=k.startsWith('g')?percent(x):k.startsWith('d')?signed(x,k.slice(1)):show(x,k.endsWith('q')||k==='returns'?'q':'s');
  return '<td class="'+(/^[dg]/.test(k)?shade(x):k==='profit'&&x<0?'down':'')+'">'+text+'</td>';
}
function renderTable(){
  const q=$('query').value.trim().toLowerCase();
  tableRows=view.rows.filter(r=>r.search.includes(q)).map(r=>({...r,vals:values(r)}));
  tableRows.sort((a,b)=>{
    const x=a.vals[sortKey],y=b.vals[sortKey];
    if(x==null||y==null)return (x==null)-(y==null)||b.cum.s-a.cum.s;
    return (x-y)*order||b.cum.s-a.cum.s;
  });
  $('found').textContent=tableRows.length+' / '+view.rows.length+' '+dimTitle();
  const first=filter.dim==='sku'?'商品 / 规格 / 编码':'商品名称';
  const head='<thead><tr><th>'+first+'</th>'+columns.map(([k,h])=>'<th><button data-sort="'+k+'">'+h+(sortKey===k?(order===1?' ↑':' ↓'):'')+'</button></th>').join('')+'</tr></thead>';
  $('summary').innerHTML=head+'<tbody>'+tableRows.map((r,i)=>{
    const sub=filter.dim==='sku'?r.key:r.codes.size+' 个 SKU';
    const status=r.now?.lines===0?'本期无记录':r.prev?.lines===0?'基期无记录':'';
    return '<tr><td><button data-row="'+i+'">'+esc(r.label)+'</button><small>'+esc(sub)+(status?'　'+status:'')+'</small></td>'+columns.map(([k])=>cell(r.vals[k],k)).join('')+'</tr>';
  }).join('')+(tableRows.length?'':'<tr><td>没有匹配的商品</td></tr>')+'</tbody>';
}
$('summary').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.sort){
    order=sortKey===b.dataset.sort?-order:-1;sortKey=b.dataset.sort;renderTable();
  }else if(b.dataset.row!=null)detail(tableRows[+b.dataset.row]);
};
$('query').oninput=renderTable;
const allDay=[['q','净销量'],['s','净销售额'],['fq','正向销量'],['fs','正向销售额'],['avg','正向均价'],['returns','退货件数'],['rs','逆向销售额'],['profit','部门毛利'],['lines','明细行数']];
function dailyTable(list){
  return '<div class="scroll"><table><thead><tr><th>日期</th>'+dayColumns.map(([,h])=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+
    list.map(([d,t])=>'<tr><td>'+d+(t?(t.lines?'':'　无记录'):'　未覆盖')+'</td>'+dayColumns.map(([k])=>'<td>'+show(t?.[k],['q','fq','returns','lines'].includes(k)?'q':'s')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function detail(r){
  if(!r)return;
  const v=view;
  const lines=v.dates.map(d=>[d,r.at(d)]);
  if(v.canCompare&&v.period)lines.unshift(...v.baseDates.map(d=>[d,r.at(d)]));
  const text=v.canCompare?'本期较基期，净销量变化 '+signed(r.delta.q,'q')+' 件，净销售额变化 '+signed(r.delta.s,'s')+' 元。':'区间净销量 '+fmt(r.cum.q)+' 件，净销售额 '+amount(r.cum.s)+' 元。';
  const actions=[['仅看此商品',()=>{filter.products=[r.key];$('query').value='';close();render()}]];
  if(filter.dim==='spu')actions.push(['查看下属 SKU',()=>{
    filter.dim='sku';filter.products=[...r.codes];filter.series='top5';$('query').value='';close();render();
  },'primary']);
  actions.push(['关闭',close]);
  modal(r.label,'<p>'+esc([...r.codes].join('、'))+'</p><p>'+wording(text)+'</p><div id="zoomPlot"></div>'+dailyTable(lines),actions,true);
  zoomChart(v,r);
}
$('daily').onclick=()=>modal('每日明细','<p>'+esc(fullScope())+'　'+esc(namesOfSelection())+'</p>'+dailyTable(view.dates.map((d,i)=>[d,view.daily[i]])),[['导出逐日明细',()=>save(true),'primary'],['关闭',close]],true);
$('copy').onclick=async()=>{
  const v=view;
  const notes=[fullScope()+'　'+namesOfSelection(),v.canNow?'本期 '+v.current+(v.canCompare?' 对比 '+v.base:''):'已覆盖日合计 '+v.range,
    '净销售额 '+amount((v.overall.now??v.overall.cum).s)+' 元，净销量 '+fmt((v.overall.now??v.overall.cum).q)+' 件。',
    ...insights(v).map(r=>r.title+'\n'+r.body),$('alert').textContent].filter(Boolean).join('\n');
  try{await navigator.clipboard.writeText(wording(notes));toast('分析已复制')}
  catch{modal('复制分析','<p>请按 Ctrl+C 复制选中的文字。</p><textarea id="notes" readonly rows="12" style="width:100%"></textarea>');$('notes').value=wording(notes);$('notes').select()}
};
function csvField(x){
  if(x==null)return '';
  if(typeof x==='number')return String(x);
  return '"'+(/^[\s]*[=+@-]/.test(x)?"'":'')+String(x).replace(/"/g,'""')+'"';
}
function save(daily){
  const v=view;
  const rows=[['经营者','平台','店铺','统计维度','商品名称','编码','规格',...(daily?['日期','覆盖状态',...dayColumns.map(([,h])=>h)]:['本期','基期','累计区间','覆盖天数','区间天数','本期状态','基期状态',...columns.map(([k,h])=>h+(k.startsWith('g')?'(%)':''))])]];
  const convert=(k,x)=>x==null?'':k.endsWith('q')||k==='lines'||k==='returns'?x:k.startsWith('g')?Number((x*100).toFixed(2)):Number((x/10000).toFixed(2));
  const state=x=>x?.lines?'有记录':x?'无记录':'未覆盖或不完整';
  for(const r of v.rows){
    const prefix=[filter.owner||'全部',filter.platform||'全部',filter.shop||'全部',dimTitle(),r.name,[...r.codes].join('、'),r.spec];
    if(daily)for(const d of v.dates){
      const t=r.at(d);
      rows.push([...prefix,d,state(t),...dayColumns.map(([k])=>convert(k,t?.[k]))]);
    }else{
      const data=values(r);
      rows.push([...prefix,v.current,v.base,v.range,v.valid.length,v.dates.length,state(r.now),state(r.prev),...columns.map(([k])=>convert(k,data[k]))]);
    }
  }
  const csv='\uFEFF'+rows.map(row=>row.map(csvField).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
  const a=document.createElement('a');a.href=url;a.download=(orders()?'订单_':'绩效_')+dimTitle()+(daily?'逐日明细':'商品对比')+'_'+filter.from+'_'+filter.to+'.csv';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  close();toast('已生成 CSV 文件');
}
$('export').onclick=()=>modal('导出数据','<p>'+esc(fullScope())+'</p><p>'+esc(view.range)+'　共 '+view.rows.length+' 款。导出当前筛选范围内全部商品，表内查找不影响导出。</p><p>两种 CSV 均可在 Excel 中打开。逐日明细按商品和日期列示，商品对比包含基期、本期及区间累计。</p>',[['逐日明细 CSV',()=>save(true)],['商品对比 CSV',()=>save(false),'primary']]);
