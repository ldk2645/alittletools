export const labels={subsidy:'国补状态',platform:'订单平台',productCode:'商品编码',productName:'商品名称',orderId:'线上订单号',tags:'标签'};
export function filterRows(rows,filter={}) {
  const tests=Object.entries(filter).map(([k,v])=>{
    if (Array.isArray(v)) {const set=new Set(v); return r=>set.has(r[k]);}
    return r=>String(r[k]).toLowerCase().includes(v.toLowerCase());
  });
  return rows.filter(r=>tests.every(test=>test(r)));
}
export function absentOptions(rows,filter={}) {
  const messages=[];
  for(const [k,v] of Object.entries(filter)) {
    if (!Array.isArray(v)) {if(v && !filterRows(rows,{[k]:v}).length) messages.push(labels[k]+'无匹配：'+v); continue;}
    const options=new Set(rows.map(r=>r[k]));
    const missing=v.filter(x=>!options.has(x));
    if(missing.length) messages.push(labels[k]+'缺少选项：'+missing.join('、'));
    if(!v.length) messages.push(labels[k]+'未选择任何选项');
  }
  return messages;
}
