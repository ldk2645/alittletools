import {$, btn, el, modal, notify} from './dom.js';
import {copyText} from '/engine/remark-engine.js';

export function scopeTitle(node) {
  const [subsidy] = JSON.parse(node.id);
  return node.kind === 'class' ? node.title : subsidy+'订单 / '+node.title;
}

export function pickCodes(node, selected, legacy, save) {
  const body = modal(scopeTitle(node)+' · 选择汇集编码'), draft = new Set(selected), names = new Map();
  for (const code of selected) names.set(code, new Set());
  for (const row of node.rows) {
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
  const previous=legacy.filter(code=>names.get(code)?.size);
  if(previous.length)bar.append(btn('勾选本节点匹配的旧版编码',()=>{
    for(const code of previous)draft.add(code);
    draw();
  }));
  search.oninput=()=>{limit=100;draw();}; form.append(search,bar,list,more,commit);body.append(form);draw();search.focus();
}

const folded = new Set();
export function renderCollection(node, result, codes, clear, copy) {
  const box=el('div',undefined,'collection');
  const details=el('details');details.open=!folded.has(node.id);
  details.ontoggle=()=>{
    if(!details.isConnected)return;
    if(details.open)folded.delete(node.id);else folded.add(node.id);
  };
  const title=scopeTitle(node)+' · 编码汇集';
  const summary=el('summary',title);
  summary.append(el('span',result.orders+' 个订单号','count'));
  details.append(summary);
  details.append(el('p','已选 '+codes.length+' 个编码 · 当前匹配 '+result.activeCodes.length+' 个 · '+result.items+' 条商品明细','collection-counts'));
  const actions=el('div',undefined,'actions');
  const copyCodes=btn('复制匹配编码',async()=>{
    await navigator.clipboard.writeText(result.activeCodes.join('\n'));notify('已复制 '+result.activeCodes.length+' 个编码');
  });
  copyCodes.disabled=!result.activeCodes.length;
  actions.append(copyCodes,btn('清空本节点汇集',clear));
  const chips=el('p',codes.join('、'),'codes');details.append(chips,actions);
  if(result.blocked){
    details.append(el('p',result.blocked,'warn'));
  }else if(result.orders){
    const area=el('textarea');area.readOnly=true;area.rows=Math.min(8,result.orders+result.groups.length);
    area.setAttribute('aria-label','汇集订单文本');area.value=copyText(result.groups);
    const buttons=el('div',undefined,'actions');
    buttons.append(btn('复制汇集订单及备注',()=>copy(result.groups),'primary'),btn('仅复制汇集订单号',()=>copy(result.groups,false)));
    details.append(area,buttons);
  }else details.append(el('p','当前筛选范围内没有这些编码的订单。','empty'));
  box.append(details);return box;
}
