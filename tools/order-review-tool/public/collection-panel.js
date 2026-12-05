import {$, btn, el, modal, notify} from './dom.js';
import {copyText} from '/engine/remark-engine.js';

export function pickCodes(orders, selected, save) {
  const body = modal('选择汇集编码'), draft = new Set(selected), names = new Map();
  for (const code of selected) names.set(code, new Set());
  for (const row of orders) {
    if (!names.has(row.productCode)) names.set(row.productCode, new Set());
    names.get(row.productCode).add(row.productName);
  }
  const form = el('div',undefined,'form'), search = el('input'), list = el('div',undefined,'options');
  const bar = el('div',undefined,'actions'), count = el('span',undefined,'muted');
  const more = btn('显示更多', () => {limit+=100; draw();});
  const commit = btn('应用汇集', async () => {
    commit.disabled=true;
    try {await save([...draft]); $('dialog').close();} finally {commit.disabled=false;}
  },'primary');
  search.type='search'; search.placeholder='查找编码或商品名称'; search.setAttribute('aria-label','查找编码或商品名称');
  let limit=100, matches=[];
  function draw() {
    const q=search.value.trim().toLowerCase();
    matches=[...names].filter(([code,items]) => [code,...items].some(t=>t.toLowerCase().includes(q)));
    const options=matches.slice(0,limit).map(([code,items])=>{
      const box=el('input'); box.type='checkbox'; box.checked=draft.has(code);
      const item=el('label'); item.append(box,el('strong',code),el('small',items.size?[...items].join(' / '):'当前无可见订单'));
      box.onchange=()=>{if(box.checked)draft.add(code);else draft.delete(code);count.textContent='已选 '+draft.size+' 个编码';};
      return item;
    });
    list.replaceChildren(...options);if(!options.length)list.append(el('p','没有匹配的编码'));
    more.hidden=matches.length<=limit;count.textContent='已选 '+draft.size+' 个编码';
  }
  bar.append(btn('勾选匹配项',()=>{for(const [code] of matches)draft.add(code);draw();}),
    btn('取消匹配项',()=>{for(const [code] of matches)draft.delete(code);draw();}),count);
  search.oninput=()=>{limit=100;draw();}; form.append(search,bar,list,more,commit);body.append(form);draw();search.focus();
}

export function renderCollection(result, codes, select, clear, copy) {
  const box=$('collection'), head=el('div',undefined,'bar'), actions=el('div',undefined,'actions');
  head.append(el('h2','商品编码汇集'),actions);actions.append(btn('选择编码',select));
  const wasOpen=box.querySelector('details')?.open ?? true;
  box.replaceChildren(head);
  if(!codes.length) return;
  const copyCodes=btn('复制所选编码',async()=>{await navigator.clipboard.writeText(codes.join('\n'));notify('已复制 '+codes.length+' 个编码');});
  actions.append(copyCodes,btn('清空汇集',clear));
  const details=el('details');details.open=wasOpen;
  details.append(el('summary','已选 '+codes.length+' 个编码 · 当前匹配 '+result.active+' 个 · '+result.items+' 条商品明细 · '+result.orders+' 个订单号'));
  const chips=el('p',codes.join('、'),'codes');details.append(chips);
  if(result.blocked){
    details.append(el('p',result.blocked,'warn'));
  }else if(result.orders){
    const area=el('textarea');area.readOnly=true;area.rows=Math.min(8,result.orders+result.groups.length);
    area.setAttribute('aria-label','汇集订单文本');area.value=copyText(result.groups);
    const buttons=el('div',undefined,'actions');
    buttons.append(btn('复制汇集订单及备注',()=>copy(result.groups),'primary'),btn('仅复制汇集订单号',()=>copy(result.groups,false)));
    details.append(area,buttons);
  }else details.append(el('p','当前筛选范围内没有这些编码的订单。','empty'));
  box.append(details);
}
