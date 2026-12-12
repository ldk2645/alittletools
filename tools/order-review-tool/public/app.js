import {collectOrders,nodeCodes,setNodeCodes} from '/engine/collection.js';
import {pickCodes,renderCollection,scopeTitle} from './collection-panel.js';
import {presetControls} from './preset-controls.js';
import {defaults,tree} from '/engine/group-engine.js';
import {remarkGroups,copyText} from '/engine/remark-engine.js';
import {editFilter,summary} from './filter-panel.js';
import {groupControl} from './group-controls.js';
import {ruleManager} from './remark-manager.js';
import {$,el,btn,label,select,modal,notify,safe,api} from './dom.js';

const empty=()=>({orders:[],warnings:[],raw:0,valid:0,duplicates:0});
let data=empty(),book=null,mapping=null,model,docs={},busy=false;
const temp=new Map(),choices=new Map();
const view=()=>docs.view.value;
const groups=rows=>remarkGroups(rows,docs.rules.value,temp,choices);
function leaves(n){return n.kind==='sku'?groups(n.rows):n.children.flatMap(leaves);}
async function save(key,value){
 const doc=await api(key,'PUT',{revision:docs[key].revision,value});docs[key]=doc;render();
}
function change(fn){const v=structuredClone(view());fn(v);return save('view',v);}
const manage=seed=>ruleManager({rules:()=>docs.rules.value,orders:()=>data.orders,save:v=>save('rules',v)},seed);
async function copy(gs,withRemark=true){const txt=copyText(gs,withRemark);if(!txt)throw Error('没有可复制的订单。');await navigator.clipboard.writeText(txt);notify('已复制 '+gs.reduce((n,g)=>n+g.rows.length,0)+' 单');}
function filterTools(n){
 const box=el('div',undefined,'actions'),f=n?view().local[n.id]||{}:view().global;
 const apply=next=>change(v=>{if(!n)v.global=next;else if(Object.keys(next).length)v.local[n.id]=next;else delete v.local[n.id];});
 box.append(el('span',summary(f),'filter-hint'),btn('筛选',()=>editFilter(n?n.title+' · 局部筛选':'全局筛选',n?n.source:data.orders,f,apply)),btn('清除筛选',()=>apply({})));return box;
}
function noteEditor(n,rows,initial=''){
 const body=modal('编辑备注 · '+n.title),form=el('div',undefined,'form'),input=el('input');input.value=initial;
 const scope=select([['temp','仅本次可见订单'],['sku','永久 · 商品编码'],['platform','永久 · 平台'],['both','永久 · 编码与平台组合']],'temp');
 form.append(label('备注内容',input),label('生效范围',scope),btn('继续',()=>{
   const text=input.value.trim();if(scope.value==='temp'){for(const r of rows){if(text)temp.set(r.key,text);else temp.delete(r.key);}render();$('dialog').close();return;}
   manage({name:n.title+' 备注',remark:text,conditions:{productCodes:scope.value==='platform'?[]:[n.title],platforms:scope.value==='sku'?[]:[...new Set(rows.map(r=>r.platform))].filter(Boolean)}});
 },'primary'));body.append(form);
}
function disclosure(id,title,count,defaultOpen=true){
 const opened=view().expanded[id]??defaultOpen;
 const toggle=btn((opened?'▾ ':'▸ ')+title,()=>change(v=>{v.expanded[id]=!opened;}),'toggle');
 toggle.setAttribute('aria-expanded',String(opened));toggle.append(el('span',count,'count'));return {opened,toggle};
}
function blockId(n,g){let hash=2166136261;for(const c of JSON.stringify([g.conflict,g.conflict?g.signature:g.remark]))hash=Math.imul(hash^c.charCodeAt(0),16777619);return n.id+':'+hash;}
function noteBlock(n,g){
 const b=el('div',undefined,'block'),{opened,toggle}=disclosure(blockId(n,g),g.conflict?'待确认的备注':g.remark?'含备注订单':'订单号',g.rows.length+' 单');
 b.append(toggle);if(!opened)return b;
 const area=el('textarea');area.readOnly=true;area.setAttribute('aria-label','订单复制文本');area.rows=Math.min(8,g.rows.length+1);area.value=g.conflict?g.rows.map(r=>r.orderId).join('\n'):copyText([g]);b.append(area);
 const actions=el('div',undefined,'actions');b.append(actions);
 if(g.conflict){
   b.append(el('p','同一订单匹配了不同备注，请确认后复制。','warn'));
   const which=select([['all','本组全部订单'],...g.rows.map(r=>[r.key,r.orderId])],'all'),pick=select(g.candidates.map(x=>[x,x]),g.candidates[0]);
   actions.append(which,pick,btn('确认采用',()=>{for(const r of g.rows)if(which.value==='all'||which.value===r.key)choices.set(r.key,{signature:g.signature,value:pick.value});render();}));
 }else actions.append(btn('复制订单号及备注',()=>copy([g]),'primary'),btn('仅复制订单号',()=>copy([g],false)),btn('编辑备注',()=>noteEditor(n,g.rows,g.remark)));
 return b;
}
function saveCodes(node,codes){
 return change(v=>{setNodeCodes(v,node,codes);if(codes.length)v.expanded[node.id]=true;});
}
async function copyCode(code){
 await navigator.clipboard.writeText(code);
 notify('已复制商品编码 '+code);
}
function renderNode(n,parent,parentCodes){
 const root=n.kind==='class',sku=n.kind==='sku',card=el('div',undefined,root?'root':'node'),head=el('div',undefined,'node-head'),tools=el('div',undefined,'node-tools');
 const {opened,toggle}=disclosure(n.id,n.title,n.rows.length+' / '+n.source.length+' 单',!sku);
 if(sku)card.dataset.productSearch=[n.title,...n.rows.map(r=>r.productName)].join(' ').toLowerCase();
 if(sku)toggle.append(el('span',[...new Set(n.rows.map(r=>r.productName))].join(' / '),'product-name'));
 head.append(toggle,tools);card.append(head);
 if(!sku)tools.append(filterTools(n));
 if(root)for(const [key,filter] of Object.entries(view().local)){
   const [status,field,value]=JSON.parse(key);
   if(status===JSON.parse(n.id)[0] && field && field!==view().modes[status]){
     tools.append(btn('清除 '+(value||'空平台')+' 分支筛选',()=>change(v=>{delete v.local[key];})));
   }
 }
 if(root)tools.append(groupControl(view().modes[JSON.parse(n.id)[0]],value=>change(v=>{v.modes[JSON.parse(n.id)[0]]=value;})));
 tools.append(btn('复制可见结果',()=>copy(leaves(n))));
 let selected;
 if(!sku){
   const codes=nodeCodes(view(),n);
   selected=new Set(codes);
   const select=()=>pickCodes(n,codes,view().collection || [],next=>saveCodes(n,next));
   const openPicker=btn(codes.length?'编码汇集（'+codes.length+'）':'编码汇集',select);
   openPicker.title='选择要在「'+scopeTitle(n)+'」汇集的商品编码';
   openPicker.disabled=!n.rows.length && !codes.length;
   tools.append(openPicker);
   if(codes.length){
     if(opened){
       const result=collectOrders(n,view(),docs.rules.value,temp,choices);
       card.append(renderCollection(n,result,codes,()=>saveCodes(n,[]),copy));
     }else{
       tools.append(btn('复制汇集订单及备注',()=>{
         const result=collectOrders(n,view(),docs.rules.value,temp,choices);
         if(result.blocked)throw Error(result.blocked);
         return copy(result.groups);
       }));
     }
   }
 }
 if(sku){
   const checked=parentCodes.has(n.title);
   const add=btn(checked?'移出汇集':'加入汇集',()=>saveCodes(parent,checked?nodeCodes(view(),parent).filter(c=>c!==n.title):[...nodeCodes(view(),parent),n.title]));
   add.title=(checked?'从「':'加入「')+scopeTitle(parent)+(checked?'」移出此编码':'」的编码汇集');
   add.setAttribute('aria-pressed',String(checked));
   tools.append(btn('复制编码',()=>copyCode(n.title)),add,btn('添加备注',()=>noteEditor(n,n.rows)));
 }
 if(opened){if(sku)card.append(...groups(n.rows).map(g=>noteBlock(n,g)));else{for(const child of n.children)card.append(renderNode(child,n,selected));if(!n.children.length)card.append(el('p','当前没有符合条件的订单','empty'));}}
 return card;
}
let branchId='',productId='';
try{if(localStorage.getItem('journal.review.mode.v1')==='columns')$('view-mode').value='columns'}catch{}
function drawColumns(){
 const active=$('view-mode').value==='columns';$('three').hidden=!active;$('tree').hidden=active;if(!active)return;
 const nodes=model.roots.flatMap(root=>[root,...root.children.filter(c=>c.kind!=='sku')]);
 const chosen=nodes.find(n=>n.id===branchId)||nodes[0];branchId=chosen.id;
 $('branches').replaceChildren(...nodes.map(n=>{const b=btn(n.title+' · '+n.rows.length,()=>{branchId=n.id;drawColumns()});b.setAttribute('aria-pressed',String(n.id===branchId));return b;}));
 const leavesOf=n=>n.kind==='sku'?[n]:n.children.flatMap(leavesOf);
 const query=$('review-search').value.toLowerCase();const list=leavesOf(chosen).filter(n=>[n.title,...n.rows.map(r=>r.productName)].join(' ').toLowerCase().includes(query));
 const selected=list.find(n=>n.id===productId)||list[0];productId=selected?.id||'';
 const mode=JSON.parse(chosen.id)[0];
 $('products').replaceChildren(filterTools(chosen),groupControl(view().modes[mode],value=>change(v=>{v.modes[mode]=value})),...list.map(n=>{const b=btn(n.title+' · '+(n.rows[0]?.productName||'')+' · '+n.rows.length,()=>{productId=n.id;drawColumns()});b.setAttribute('aria-pressed',String(n.id===productId));return b;}));
 const detail=$('order-detail');detail.replaceChildren();if(!selected){detail.textContent='没有符合条件的商品';return}
 const parent=nodes.find(n=>n.children.some(c=>c.id===selected.id));detail.append(renderNode(selected,parent,new Set(nodeCodes(view(),parent))));
 const codes=nodeCodes(view(),chosen);if(codes.length)detail.append(renderCollection(chosen,collectOrders(chosen,view(),docs.rules.value,temp,choices),codes,()=>saveCodes(chosen,[]),copy));
 detail.append(btn('编辑本节点编码汇集',()=>pickCodes(chosen,codes,view().collection||[],next=>saveCodes(chosen,next))));
}
$('view-mode').onchange=()=>{try{localStorage.setItem('journal.review.mode.v1',$('view-mode').value)}catch{}drawColumns()};
function searchTree(){
 const term=$('review-search').value.trim().toLowerCase();
 for(const node of $('tree').querySelectorAll('[data-product-search]'))node.hidden=!!term&&!node.dataset.productSearch.includes(term);
}
$('review-search').oninput=()=>{searchTree();drawColumns()};
function render(){
 model=tree(data.orders,view());$('globalBar').replaceChildren(filterTools(null));
 const [sub,other]=model.roots,visible=model.rows,pdd=other.rows.filter(r=>r.family==='拼多多').length,issues=[...model.warnings,...data.warnings];
 const stats=[['可见 / 去重后',visible.length+' / '+data.orders.length],['国补',sub.rows.length],['非国补',other.rows.length],['非国补 · 拼多多',pdd],['非国补 · 其他平台',other.rows.length-pdd],['异常与筛选提示',issues.length]];
 $('stats').replaceChildren(...stats.map(([k,v])=>{const d=el('div',k);d.append(el('strong',String(v)));return d;}));
 $('issues').hidden=!issues.length;$('issues').querySelector('summary').textContent='查看 '+issues.length+' 条异常与筛选提示'+(model.warnings.length?' · '+model.warnings[0]:'');
 const details=$('issues').querySelector('div');details.replaceChildren();for(const msg of issues)details.append(el('p',msg));
 $('tree').replaceChildren(...model.roots.map(n=>renderNode(n)));renderPresets();searchTree();drawColumns();
}
const fields={tags:'标签',productCode:'商品编码',productName:'商品名称',orderId:'线上订单号',platform:'平台',exceptionType:'异常类型'};
function drawMap(info){
 mapping={...info.mapping};$('columns').replaceChildren();for(const [k,title] of Object.entries(fields)){
   const s=select([['-1','请选择列'],...info.names.map((name,i)=>[String(i),(i+1)+' · '+(name||'空表头')])],String(mapping[k]));s.onchange=()=>{mapping[k]=Number(s.value);};$('columns').append(label(title+' ',s));
 }
}
function context(){return {token:book.token,sheet:Number($('sheet').value),header:Number($('headerRow').value)};}
function resetData(){data=empty();temp.clear();choices.clear();}
async function readOrders(){
 const result=await api('orders','POST',{...context(),mapping});resetData();data=result;
 $('fileName').textContent=book.name+' · 原始 '+data.raw+' 行 · 首轮排除线上锁定 '+data.lockedRows+' 行 · 有效 '+data.valid+' 行 · 去重 '+data.duplicates+' 行 · '+data.orders.length+' 单';render();
}
async function chooseSheet(){
 resetData();render();const info=book.sheets[Number($('sheet').value)];$('headerRow').value=info.header;drawMap(info);$('fileName').textContent=book.name+' · 请检查字段映射';
 if(Object.values(mapping).every(i=>i>=0))await readOrders();else notify('未识别全部字段，请检查表头并映射缺少的列（含异常类型）。');
}
async function load(file){
 const form=new FormData();if(file)form.append('file',file);
 const next=await api(file?'upload':'sample','POST',file?form:{});if(book)await api('clear','POST',{token:book.token});
 book=next;$('sheet').replaceChildren(...book.sheets.map((s,i)=>new Option(s.name,i)));$('sheet').value=String(book.sheets.indexOf(book.sheets.reduce((a,b)=>a.score>=b.score?a:b)));
 $('mapping').hidden=false;await chooseSheet();
}
async function locked(fn){if(busy)return;busy=true;document.querySelector('main').inert=true;try{await fn();}finally{busy=false;document.querySelector('main').inert=false;}}
function on(id,fn){$(id).onclick=()=>safe(fn);}
on('manage',()=>manage());on('help',()=>modal('使用帮助').append(el('p','选择 Excel 后核对工作表和六个字段。系统先从异常类型中排除线上锁定，再分类。可用全局筛选限定范围，再在分类内分组或筛选。节点数量为当前可见 / 进入节点的单数。在分类或平台栏点「编码汇集」可汇集该节点当前可见订单。商品行的「加入汇集」加入其直属节点。点击商品展开订单号。备注冲突需先确认，收起节点仍可复制全部可见订单。')));
on('closeDialog',()=>$('dialog').close());on('upload',()=>$('file').click());on('sample',()=>locked(()=>load()));
$('file').onchange=()=>safe(async()=>{const f=$('file').files[0];$('file').value='';if(f)await locked(()=>load(f));});
const drop=document.querySelector('.import');drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag');};drop.ondragleave=()=>drop.classList.remove('drag');
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');if(e.dataTransfer.files[0])safe(()=>locked(()=>load(e.dataTransfer.files[0])));};
$('sheet').onchange=()=>safe(()=>locked(chooseSheet));$('headerRow').onchange=()=>safe(()=>locked(async()=>{resetData();render();$('fileName').textContent=book.name+' · 待读取';drawMap(await api('columns','POST',context()));}));on('applyMap',()=>locked(readOrders));
on('clear',async()=>{if(book)await api('clear','POST',{token:book.token});book=null;resetData();$('mapping').hidden=true;$('fileName').textContent='拖入 .xlsx，或选择本机文件';render();});
on('reset',async()=>{if(confirm('恢复默认筛选、分组、展开状态并清空当前视图的编码汇集？常用方案与永久备注会保留。'))await save('view',defaults());});
for(const [id,opened] of [['expand',true],['collapse',false]])on(id,()=>change(v=>{function walk(n){v.expanded[n.id]=opened;if(n.kind==='sku')for(const g of groups(n.rows))v.expanded[blockId(n,g)]=opened;n.children.forEach(walk);}model.roots.forEach(walk);}));
const renderPresets=presetControls(()=>docs.presets.value,view,v=>save('presets',v),v=>save('view',v));
const zoom=$('zoom');
function applyZoom(value){
 if(!Array.from(zoom.options).some(o=>o.value===value))value='auto';
 zoom.value=value; document.documentElement.dataset.zoom=value;
}
let savedZoom='auto';
try{savedZoom=localStorage.getItem('order-review.zoom')||'auto';}catch{}
applyZoom(savedZoom);
zoom.onchange=()=>{applyZoom(zoom.value);try{localStorage.setItem('order-review.zoom',zoom.value);}catch{}};
document.querySelector('main').inert=true;
try{for(const key of ['view','presets','rules'])docs[key]=await api(key);render();document.querySelector('main').inert=false;}catch(e){$('fileName').textContent=e.message;}
