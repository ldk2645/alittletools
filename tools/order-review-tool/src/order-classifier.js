const erpSubsidyTag='以旧换新·国家补贴';
function isSubsidized(tags) {
  return tags.includes('国补') || tags.split(/[,，;；\r\n]/u).some(tag=>tag.trim()===erpSubsidyTag);
}

export function classify({rows,raw,lockedRows=0,warnings:initial},aliases) {
  const warnings=[...initial], unique=new Map(), seenIds=new Map(), names=new Map();
  const platforms=new Map(Object.entries(aliases).flatMap(([p,values])=>[p,...values].map(v=>[v,p])));
  for (const r of rows) {
    const subsidy=isSubsidized(r.tags)?'国补':'非国补';
    const platform=platforms.get(r.platform)??r.platform;
    if (!platforms.has(r.platform)) warnings.push('第 '+r.line+' 行平台'+(r.platform?'未配置别名，按原值保留':'为空')+'。');
    if (/非国补|取消国补/.test(r.tags)) warnings.push('第 '+r.line+' 行标签存在歧义，依包含规则归入国补。');
    const classInfo=JSON.stringify([subsidy,platform]);
    if (seenIds.has(r.orderId) && seenIds.get(r.orderId)!==classInfo) warnings.push('第 '+r.line+' 行订单号的分类或平台与前次记录冲突。');
    else seenIds.set(r.orderId,classInfo);
    const key=JSON.stringify([subsidy,r.productCode,r.orderId]);
    if (!names.has(r.productCode)) names.set(r.productCode,new Set());
    names.get(r.productCode).add(r.productName);
    if (!unique.has(key)) unique.set(key,{...r,key,platform,subsidy,family:platform==='拼多多'?'拼多多':'非拼多多',platforms:[platform]});
    else if (!unique.get(key).platforms.includes(platform)) unique.get(key).platforms.push(platform);
  }
  for (const [code,set] of names) if (set.size>1) warnings.push('商品 '+code+' 有多个名称：'+[...set].join(' / '));
  return {raw,lockedRows,valid:rows.length,duplicates:rows.length-unique.size,orders:[...unique.values()],warnings};
}
