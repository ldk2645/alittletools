const keys=['q','s','fq','fs','rq','rs','returns','profit','lines'];
export const fmt=(x,d=0)=>x==null?'—':x.toLocaleString('zh-CN',{minimumFractionDigits:d,maximumFractionDigits:d});
export const amount=x=>x==null?'—':fmt(x/10000,2);
export const show=(x,k)=>k==='q'||k==='lines'?fmt(x):amount(x);
export const signed=(x,k)=>x==null?'—':(x>0?'+':'')+show(x,k);
export const rate=(v,p)=>v==null||p==null||p<=0?null:(v-p)/p;
export const percent=x=>x==null?'—':(x>0?'+':'')+fmt(x*100,1)+'%';
export const shift=(d,n)=>new Date(Date.parse(d+'T00:00Z')+86400000*n).toISOString().slice(0,10);
export const span=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1;
export const short=d=>d.slice(5).replace('-','/');
export const interval=(a,b)=>a===b?a:a+' 至 '+b;
export const matches=(g,f)=>['owner','platform','shop'].every(k=>!f[k]||g[k]===f[k]);
export const uniq=a=>[...new Set(a)].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));
export const skuLabel=r=>r.name+' / '+(r.spec||r.sku);
export const toKey=(r,dim)=>dim==='sku'?r.sku:r.name;
export function combine(files) {
  const blocks=new Map();
  for(const f of files)for(const g of f.groups)blocks.set(g.key,g);
  return [...blocks.values()];
}
export function overlap(groups,incoming){
  const old=new Map(groups.map(g=>[g.key,g.hash]));
  return {
    repeated:incoming.filter(g=>old.get(g.key)===g.hash),
    conflicts:incoming.filter(g=>old.has(g.key)&&old.get(g.key)!==g.hash)
  };
}
export function catalog(groups,dim){
  const map=new Map();
  for(const g of groups)for(const r of g.rows){
    const key=toKey(r,dim);
    if(!map.has(key))map.set(key,{key,name:r.name,spec:r.spec,sku:r.sku,codes:new Set(),names:new Set(),specs:new Set()});
    const p=map.get(key);
    p.codes.add(r.sku);p.names.add(r.name);
    if(r.spec)p.specs.add(r.spec);
  }
  return [...map.values()].map(p=>{
    p.spec=[...p.specs].join(' / ');
    p.name=[...p.names].join(' / ');
    p.label=dim==='sku'?skuLabel(p):p.name;
    p.search=[p.name,p.spec,...p.codes].join(' ').toLowerCase();
    return p;
  });
}

function empty(){return Object.fromEntries(keys.map(k=>[k,0]))}
function add(t,r){
  for(const k of keys)t[k]=t[k]==null||r[k]==null?null:t[k]+r[k];
  return t;
}
function finish(t){
  t.avg=t.fq>0?t.fs/t.fq:null;
  t.margin=t.s>0&&t.profit!=null?t.profit/t.s:null;
  return t;
}
function total(list){return finish(list.reduce(add,empty()))}
function days(start,n){return Array.from({length:n},(_,i)=>shift(start,i))}
export function build(groups,f) {
  const n=span(f.from,f.to);
  if(!Number.isInteger(n)||n<1||n>3660)throw new Error('请设置有效的起止日期，单次分析最多 3,660 天。');
  const scope=groups.filter(g=>matches(g,f));
  const covered=new Set(scope.map(g=>g.date));
  const dates=days(f.from,n), valid=dates.filter(d=>covered.has(d));
  const period=f.compare==='period'||n===1;
  const current=period?dates:[f.to];
  const base=period?days(shift(f.from,-n),n):[f.from];
  const missing=dates.filter(d=>!covered.has(d));
  const baseMissing=base.filter(d=>!covered.has(d));
  const canNow=current.every(d=>covered.has(d));
  const canCompare=canNow&&!baseMissing.length;
  const range=new Set([...dates,...base]);
  const selected=new Set(f.products);
  const products=catalog(scope,f.dim);
  const series=new Map();
  for(const g of scope){
    if(!range.has(g.date))continue;
    for(const r of g.rows){
      const k=toKey(r,f.dim);
      if(selected.size&&!selected.has(k))continue;
      if(!series.has(k))series.set(k,new Map());
      const data=series.get(k);
      if(!data.has(g.date))data.set(g.date,empty());
      add(data.get(g.date),r);
    }
  }
  function summarize(at) {
    const cum=total(valid.map(at));
    const now=canNow?total(current.map(at)):null;
    const prev=canCompare?total(base.map(at)):null;
    const delta=Object.fromEntries([...keys,'avg','margin'].map(k=>[k,now?.[k]!=null&&prev?.[k]!=null?now[k]-prev[k]:null]));
    return {cum,now,prev,delta};
  }
  const rows=[];
  for(const p of products){
    const data=series.get(p.key);
    if(!data&&(!selected.has(p.key)))continue;
    if(!selected.has(p.key)&&!canCompare&&data&&![...data.keys()].some(d=>d>=f.from&&d<=f.to))continue;
    const at=d=>covered.has(d)?finish(data?.get(d)??empty()):null;
    rows.push({...p,...summarize(at),at});
  }
  const daily=dates.map(d=>covered.has(d)?total(rows.map(r=>r.at(d))):null);
  const overall=summarize(d=>total(rows.map(r=>r.at(d))));
  // A profitable model can contain an unprofitable specification.
  const skuTotals=new Map(), relevant=new Set(canNow?current:valid);
  for(const g of scope){
    if(!relevant.has(g.date))continue;
    for(const r of g.rows){
      if(selected.size&&!selected.has(toKey(r,f.dim)))continue;
      if(!skuTotals.has(r.sku))skuTotals.set(r.sku,{...empty(),sku:r.sku,name:r.name,spec:r.spec});
      const part=skuTotals.get(r.sku);
      if(!part.spec)part.spec=r.spec;
      add(part,r);
    }
  }
  const loss=[...skuTotals.values()].filter(t=>t.q>0&&t.profit<0).sort((a,b)=>a.profit-b.profit)[0];
  const label=ds=>interval(ds[0],ds.at(-1));
  const mix=new Set(scope.filter(g=>range.has(g.date)).map(g=>JSON.stringify([g.owner,g.platform,g.shop])));
  const counts=new Map();
  for(const g of scope)if(range.has(g.date))counts.set(g.date,(counts.get(g.date)||0)+1);
  const variableScope=[...counts.values()].some(c=>c!==mix.size);
  return {f,products,dates,daily,overall,rows,missing,baseMissing,valid,canCompare,canNow,period,variableScope,loss,
    current:label(current),base:label(base),range:label(dates),currentDates:current,baseDates:base};
}

function money(x){return amount(Math.abs(x))+' 元'}
function change(x,unit='元') {
  if(x===0)return '持平';
  return (x>0?'增加 ':'减少 ')+(unit==='元'?money(x):fmt(Math.abs(x))+' 件');
}
function clipped(v){return v.replace(/^米家(?=.{6,})/,'')}
function strongest(rows,k,dir){
  return rows.filter(r=>r.delta[k]*dir>0).sort((a,b)=>(b.delta[k]-a.delta[k])*dir)[0];
}

// Arithmetic contributions only. Sales adjustments have their own residual, separate from returns.
export function decompose(a,b) {
  if(!a||!b||a.avg==null||b.avg==null)return null;
  const volume=(a.fq-b.fq)*b.avg;
  const price=a.fs-b.fs-volume;
  const reverse=a.rs-b.rs;
  const other=(a.s-a.fs-a.rs)-(b.s-b.fs-b.rs);
  return {volume,price,reverse,other};
}
export function insights(v) {
  const {now:a,prev:b,cum:c,delta:d}=v.overall;
  const parts=[];
  const insert=(title,body)=>parts.push({title,body});
  if(v.f.orders){
    const top=[...v.rows].sort((x,y)=>y.cum.s-x.cum.s)[0];
    insert('区间销售表现','已覆盖日期合计 '+fmt(c.q)+' 件，商品金额 '+amount(c.s)+' 元。'+(top?top.label+' 金额最高，合计 '+amount(top.cum.s)+' 元。':''));
    if(!v.canCompare){
      insert('商品均价','按商品金额除以数量计算，区间均价为 '+amount(c.avg)+' 元。优惠分摊可能造成商品金额与整单实付不同。');
      insert('对比范围','缺少可比日期，请追加订单表。可按平台和店铺筛选，查看各规格的销售构成。');
    }else{
      const bridge=decompose(a,b),r=strongest(v.rows,'s',d.s<0?-1:1);
      insert('商品金额'+change(d.s),'订单销量'+change(d.q,'件')+'。'+(bridge?'销量影响 '+signed(bridge.volume,'s')+' 元，均价和结构影响 '+signed(bridge.price,'s')+' 元。':'件数不足，暂不拆解量价。'));
      insert('重点商品',r?clipped(r.label)+' 金额'+change(r.delta.s)+'，销量从 '+fmt(r.prev.q)+' 件变为 '+fmt(r.now.q)+' 件。请核对规格占比和成交价。':'商品金额无变化。');
    }
    return parts;
  }
  if(!v.canCompare){
    const top=[...v.rows].sort((x,y)=>y.cum.s-x.cum.s)[0];
    if(top&&top.cum.s>0)insert('销售额最高的商品',top.label+' 净售 '+fmt(top.cum.q)+' 件，净销售额 '+money(top.cum.s)+'。');
    else insert('区间净额','已覆盖日期净销量 '+fmt(c.q)+' 件，净销售额 '+amount(c.s)+' 元。');
    insert('正向销售与退货','正向 '+fmt(c.fq)+' 件，销售额 '+amount(c.fs)+' 元。退货 '+fmt(c.returns)+' 件，逆向销售额 '+amount(c.rs)+' 元。');
    insert('补齐对比数据','当前范围缺少'+(!v.canNow?'本期':'对比期')+'记录，暂不计算增减幅度。可追加对应日期的明细或调整日期。');
    return parts;
  }
  const winner=strongest(v.rows,'s',1),loser=strongest(v.rows,'s',-1);
  const focus=d.s<0?loser:winner;
  const reasons=[winner,loser].filter(Boolean);
  const q=strongest(v.rows,'q',d.q<0?-1:1);
  let summary=reasons.map(r=>clipped(r.label)+' 净销售额'+change(r.delta.s)+(r.prev.s<0?'（基期为负）':'')).join('，');
  if(q)summary+=(summary?'。':'')+clipped(q.label)+' 净销量从 '+fmt(q.prev.q)+' 件变为 '+fmt(q.now.q)+' 件';
  else if(!summary&&v.rows.some(r=>r.delta.q))summary='净销量合计持平，商品间增减相互抵消';
  insert('哪些商品影响最大',summary?summary+'。':'各商品净销售额与净销量均持平。');
  const bridge=decompose(a,b);
  let movement='正向销量'+change(d.fq,'件')+'，退货'+change(d.returns,'件')+'。';
  if(bridge){
    movement+='按基期均价计算，销量影响 '+signed(bridge.volume,'s')+' 元，均价及结构影响 '+signed(bridge.price,'s')+' 元，退货影响 '+signed(bridge.reverse,'s')+' 元。';
    if(bridge.other)movement+='其他调整 '+signed(bridge.other,'s')+' 元。';
  }else{
    movement+='正向销售额'+change(d.fs)+'，逆向销售额'+change(d.rs)+'。均价不可比，跳过量价拆分。';
  }
  insert('净销售额'+change(d.s),movement);
  const risk=strongest(v.rows,'profit',-1);
  if(d.profit!=null && d.profit<0&&risk){
    const reason=risk.now.lines===0
      ?clipped(risk.label)+' 本期无记录，基期毛利 '+amount(risk.prev.profit)+' 元。'
      :clipped(risk.label)+' 毛利减少 '+money(risk.delta.profit)+'。';
    const hint=v.loss?clipped(skuLabel(v.loss))+' 本期净售 '+fmt(v.loss.q)+' 件，毛利 '+amount(v.loss.profit)+' 元，优先核对进价、优惠和费用。'
      :'核对基期与本期的进价、退货及费用调整。';
    insert(d.s>0?'销售增长，毛利下降':'部门毛利'+change(d.profit),reason+hint);
  }else if(v.loss){
    insert('有销量的亏损规格',clipped(skuLabel(v.loss))+' 净售 '+fmt(v.loss.q)+' 件，部门毛利 '+amount(v.loss.profit)+' 元。先核对该规格的成交价、进货成本、退货和费用明细。');
  }else if(d.returns>0){
    const r=strongest(v.rows,'returns',1);
    insert('先核对退货',clipped(r.label)+' 退货增加 '+fmt(r.delta.returns)+' 件。按原订单核对退货原因和成交日期，避免用当天销售量计算同批退货率。');
  }else if(loser){
    insert('下一步核查',clipped(loser.label)+' 正向销量'+change(loser.delta.fq,'件')+'，退货'+change(loser.delta.returns,'件')+'。'+(loser.delta.fq<0?'先看该商品库存和活动状态，再对照同入口访客数与支付转化率。':'优先核对成交规格、优惠金额和逆向订单。'));
  }else if(focus){
    insert('验证增长来源','核对'+clipped(focus.label)+' 的规格占比与成交价，再看同入口访客和支付转化变化。仅凭绩效表无法确定流量或活动效果。');
  }else insert('下一步核查','核对正向成交、退货和费用调整，确认净额持平是否掩盖明细变化。');
  return parts;
}
