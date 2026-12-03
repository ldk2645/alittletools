export function matches(rule,row) {
  const {productCodes,platforms}=rule.conditions;
  return (!productCodes.length||productCodes.includes(row.productCode)) && (!platforms.length||row.platforms.some(p=>platforms.includes(p)));
}
export function remarkGroups(rows,rules,temporary=new Map(),decisions=new Map()) {
  const groups=new Map();
  for(const row of rows) {
    const candidates=[...new Set(rules.filter(r=>r.enabled&&matches(r,row)).map(r=>r.remark))].sort();
    const signature=JSON.stringify(candidates), decision=decisions.get(row.key);
    const resolved=decision?.signature===signature && candidates.includes(decision.value);
    const conflict=candidates.length>1&&!resolved;
    const remark=resolved?decision.value:(temporary.get(row.key)??candidates[0]??'');
    const key=JSON.stringify([conflict,conflict?signature:remark]);
    if(!groups.has(key)) groups.set(key,{rows:[],conflict,remark,candidates,signature});
    groups.get(key).rows.push(row);
  }
  return [...groups.values()];
}
export function copyText(groups,withRemark=true) {
  if(groups.some(g=>g.conflict)) throw Error('请先选择冲突订单采用的备注。');
  return groups.map(g=>[...g.rows.map(r=>r.orderId),...(withRemark&&g.remark?[g.remark]:[])].join('\n')).join('\n\n');
}
