import {labels} from '/engine/filter-engine.js';
import {el,btn,label,select,modal,$} from './dom.js';
export const summary=f=>Object.entries(f).map(([k,v])=>labels[k]+' '+(Array.isArray(v)?v.slice(0,3).map(x=>x||'（空白）').join('、')+(v.length>3?' 等 '+v.length+' 项':'')||'无选项':v)).join(' · ')||'全部';
export function editFilter(title,rows,current,apply){
 const body=modal(title),form=el('div',undefined,'form'),draft=structuredClone(current);
 body.append(form);
 const status=select([['','全部'],['国补','国补'],['非国补','非国补']],draft.subsidy?.[0]||'');
 status.onchange=()=>{if(status.value) draft.subsidy=[status.value];else delete draft.subsidy;};form.append(label(labels.subsidy,status));
 for(const k of ['platform','productCode']){
   const options=[...new Set([...rows.map(r=>r[k]),...(draft[k]||[])])], chosen=new Set(draft[k]??options);
   const box=el('details',undefined,'field'),cap=el('summary'),search=el('input'),bar=el('div',undefined,'actions'),list=el('div',undefined,'options');
   search.type='search';search.placeholder='搜索'+labels[k];box.append(cap,search,bar,list);form.append(box);
   let limit=100;
   const matching=()=>options.filter(v=>(v||'（空白）').toLowerCase().includes(search.value.toLowerCase()));
   function draw(){cap.textContent=labels[k]+' · '+(draft[k]===undefined?'全部':chosen.size+' 项');list.replaceChildren();
     const matches=matching();
     for(const v of matches.slice(0,limit)){const input=el('input');input.type='checkbox';input.checked=chosen.has(v);input.onchange=()=>{input.checked?chosen.add(v):chosen.delete(v);draft[k]=[...chosen];draw();};const l=el('label');l.append(input,document.createTextNode(v||'（空白）'));list.append(l);}
     if(matches.length>limit)list.append(btn('显示更多',()=>{limit+=100;draw();}));}
   for(const action of ['全选','取消全选','反选','清除筛选'])bar.append(btn(action,()=>{if(action==='清除筛选'){chosen.clear();options.forEach(v=>chosen.add(v));delete draft[k];}else{for(const v of matching()) {if(action==='全选'||action==='反选'&&!chosen.has(v))chosen.add(v);else chosen.delete(v);}draft[k]=[...chosen];}draw();}));
   search.oninput=()=>{limit=100;draw();};draw();
 }
 for(const k of ['productName','orderId','tags']){const input=el('input');input.value=draft[k]||'';input.placeholder='包含文字';input.oninput=()=>{if(input.value.trim())draft[k]=input.value.trim();else delete draft[k];};form.append(label(labels[k],input));}
 form.append(btn('应用筛选',async()=>{await apply(draft);$('dialog').close();},'primary'));
}
