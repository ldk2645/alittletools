export function originalId(cell) {
  if (!cell || cell.value == null || cell.text === '') return { issue: '缺少原始订单号' };
  if (typeof cell.value === 'number') {
    if (!Number.isSafeInteger(cell.value) || String(Math.abs(cell.value)).length > 15) return { issue: '数字单元格可能已失真' };
    // Excel may already have discarded leading zeros. Only copy source text.
    return { issue: '数字型标识，原始文本待确认' };
  }
  if (typeof cell.value !== 'string' || !/^\d+$/.test(cell.value)) return { issue: '无法验证的标识或未关联调整' };
  return { id: cell.value };
}

export function addOrder(state, identifier, row, record) {
  if (!identifier.id) {
    const key=identifier.issue;
    state.issues[key]=(state.issues[key]||0)+1;
    return;
  }
  const id=identifier.id;
  if(!state.orders.has(id))state.orders.set(id,{id,refs:[],forward:false,complete:true,fulfillmentKnown:true,departmentKnown:true,trade:0,fulfillment:0,department:0});
  const order=state.orders.get(id);
  order.refs.push(row);
  order.forward ||=record.type==='正向订单';
  order.complete &&=record.trade!==null;
  order.trade+=record.trade??0;
  order.fulfillmentKnown &&= record.fulfillment!==null;
  order.departmentKnown &&= record.department!==null;
  order.fulfillment+=record.fulfillment??0;
  order.department+=record.department??0;
}
export function finishOrders(state) {
  return [...state.orders.values()].map(o=>{
    const trade=o.complete?o.trade:null;
    const reasons=[];
    if(o.forward&&trade!==null&&trade<0)reasons.push('进销亏损');
    if(o.forward&&o.fulfillmentKnown&&o.fulfillment<0)reasons.push('履约毛利为负');
    if(o.forward&&o.departmentKnown&&o.department<0)reasons.push('部门毛利为负');
    return {id:o.id,refs:o.refs,trade:trade===null?null:trade/100,fulfillment:o.fulfillmentKnown?o.fulfillment/100:null,department:o.departmentKnown?o.department/100:null,
      reasons,status:reasons.length?'期内已关联明细亏损':o.forward?'未确认亏损':'仅逆向或调整线索'};
  });
}
