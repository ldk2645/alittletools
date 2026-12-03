export const $=id=>document.getElementById(id);
export function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
export function btn(text,fn,cls){const n=el('button',text,cls);n.type='button';n.onclick=()=>safe(fn);return n;}
export async function safe(fn){try{await fn();}catch(e){alert(e.message);}}
export function select(options,val){const n=el('select');for(const [v,t] of options)n.add(new Option(t,v));n.value=val;return n;}
export function label(text,input){const l=el('label',text);l.append(input);return l;}
export function modal(title){$('dialogTitle').textContent=title;const b=$('dialogBody');b.replaceChildren();if(!$('dialog').open)$('dialog').showModal();return b;}
export function notify(msg){const n=$('status');n.textContent=msg;n.hidden=false;clearTimeout(notify.timer);notify.timer=setTimeout(()=>n.hidden=true,3500);}
export async function api(route,method='GET',body){const form=body instanceof FormData;const r=await fetch('/api/'+route,{method,headers:body&&!form?{'Content-Type':'application/json'}:{},body:body?(form?body:JSON.stringify(body)):undefined});const data=await r.json();if(!r.ok)throw Error(data.error||'请求失败');return data;}
