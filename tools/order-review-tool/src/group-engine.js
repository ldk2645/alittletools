import {filterRows,absentOptions} from './filter-engine.js';
export const defaults=()=>({global:{},local:{},modes:{'国补':'sku','非国补':'family'},expanded:{},collections:{}});
export const modes={sku:'直接按商品编码',family:'拼多多 / 非拼多多 → 商品编码',platform:'具体平台 → 商品编码'};
export function partition(rows,field) {
  const groups=new Map();
  for(const row of rows){ const key=row[field]; if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(row); }
  return groups;
}
export function tree(orders,view) {
  const global=filterRows(orders,view.global), warnings=absentOptions(orders,view.global);
  function node(path,title,source,kind) {
    const id=JSON.stringify(path), filter=view.local[id]||{};
    const effective=filterRows(source,filter);
    const n={id,title,source,kind,children:[],rows:effective};
    for(const msg of absentOptions(source,filter)) warnings.push(path.join(' / ')+' · '+msg);
    const mode=view.modes[path[0]];
    let visible=effective;
    if(kind==='class') {
      // Branch predicates follow their business scope across presentation modes.
      for(const field of ['family','platform'].filter(f=>f!==mode)) {
        const kept=new Set();
        for(const [key,part] of partition(visible,field)) {
          const rule=view.local[JSON.stringify([path[0],field,key])];
          for(const msg of absentOptions(part,rule)) warnings.push(path[0]+' / '+(key||'空平台')+' · '+msg);
          for(const r of (rule?filterRows(part,rule):part)) kept.add(r.key);
        }
        visible=visible.filter(r=>kept.has(r.key));
      }
    }
    n.rows=visible;
    if(kind==='class' && mode!=='sku') {
      for(const [key,rows] of partition(visible,mode)) n.children.push(node([...path,mode,key],key||'（空平台）',rows,'branch'));
      const retained=new Set(n.children.flatMap(c=>c.rows.map(r=>r.key)));
      n.rows=visible.filter(r=>retained.has(r.key));
    } else {
      for(const [code,rows] of partition(visible,'productCode')) n.children.push({kind:'sku',title:code,id:JSON.stringify([...path,'sku',code]),source:rows,rows,children:[]});
    }
    return n;
  }
  const roots=['国补','非国补'].map(s=>node([s],s+'订单',global.filter(r=>r.subsidy===s),'class'));
  for(const [id,filter] of Object.entries(view.local)) {
    const [s,mode,value]=JSON.parse(id);
    if(mode && !global.some(r=>r.subsidy===s && r[mode]===value) && Object.keys(filter).length) warnings.push(s+' / '+(value||'空平台')+'：当前父级无此节点，已保留筛选。');
  }
  return {roots,warnings,rows:roots.flatMap(n=>n.rows)};
}
