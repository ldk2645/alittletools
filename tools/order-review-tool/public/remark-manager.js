import {matches} from '/engine/remark-engine.js';
import {el,btn,label,modal,$,notify,safe} from './dom.js';
const parts=text=>[...new Set(text.split(/[，,\n]/).map(v=>v.trim()).filter(Boolean))];
export function ruleManager({rules,orders,save},seed){
 const current=()=>rules();
 function edit(rule,existing=false){
   const body=modal(existing?'修改永久备注':'新增永久备注'), form=el('form',undefined,'form');
   const inputs={};for(const [key,title,value] of [['name','规则名称',rule.name],['remark','备注内容',rule.remark],['productCodes','商品编码（多个用逗号分开）',rule.conditions.productCodes.join(',')],['platforms','平台（多个用逗号分开）',rule.conditions.platforms.join(',')]]){
     const input=el('input');input.value=value;input.required=['name','remark'].includes(key);inputs[key]=input;form.append(label(title,input));
   }
   const submit=el('button','保存规则','primary');form.append(submit);body.append(form);
   form.onsubmit=e=>{e.preventDefault();safe(async()=>{
     const next={...rule,name:inputs.name.value.trim(),remark:inputs.remark.value.trim(),conditions:{platforms:parts(inputs.platforms.value),productCodes:parts(inputs.productCodes.value)},updatedAt:new Date().toISOString()};
     await save(existing?current().map(r=>r.id===rule.id?next:r):[...current(),next]);show();notify('规则已保存');
   });};
 }
 function create(seed={}){const now=new Date().toISOString();edit({id:crypto.randomUUID(),name:seed.name||'',remark:seed.remark||'',conditions:seed.conditions||{platforms:[],productCodes:[]},enabled:true,createdAt:now,updatedAt:now});}
 function show(){
   const body=modal('永久备注管理'),search=el('input'),actions=el('div',undefined,'actions'),list=el('div');
   search.type='search';search.placeholder='搜索规则、备注、平台或编码';
   const upload=el('input');upload.type='file';upload.accept='.json';upload.hidden=true;
   upload.onchange=()=>safe(async()=>{if(!upload.files.length)return;const doc=JSON.parse(await upload.files[0].text());if(doc.version!==1||!Array.isArray(doc.rules))throw Error('规则文件格式无效。');
     if(confirm('使用导入规则替换当前永久规则？')){await save(doc.rules);show();}});
   actions.append(btn('新增规则',()=>create()),btn('导入规则',()=>upload.click()),btn('导出规则',()=>{const a=el('a'),url=URL.createObjectURL(new Blob([JSON.stringify({version:1,rules:current()},null,2)],{type:'application/json'}));a.href=url;a.download='审单备注规则.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}),upload);
   body.append(actions,search,list);
   function draw(){list.replaceChildren();const found=current().filter(r=>[r.name,r.remark,...r.conditions.platforms,...r.conditions.productCodes].join(' ').includes(search.value));
     if(!found.length)list.append(el('p','没有匹配的备注规则','empty'));
     for(const r of found){const card=el('div',undefined,'rule'),bar=el('div',undefined,'actions');
       card.append(el('strong',r.name+' · '+(r.enabled?'已启用':'已停用')),el('p',r.remark),el('small','商品 '+(r.conditions.productCodes.join('、')||'全部')+' · 平台 '+(r.conditions.platforms.join('、')||'全部')+' · 条件匹配 '+orders().filter(o=>matches(r,o)).length+' 单'));
       bar.append(btn('编辑',()=>edit(r,true)),btn(r.enabled?'停用':'启用',async()=>{await save(current().map(x=>x.id===r.id?{...r,enabled:!r.enabled,updatedAt:new Date().toISOString()}:x));draw();}),btn('删除',async()=>{if(confirm('删除永久规则「'+r.name+'」？')){await save(current().filter(x=>x.id!==r.id));draw();}}));card.append(bar);list.append(card);
     }}
   search.oninput=draw;draw();
 }
 if(seed)create(seed);else show();
}
