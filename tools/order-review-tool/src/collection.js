import {remarkGroups} from './remark-engine.js';

export function nodeCodes(view, node) {
  return view.collections?.[node.id] ?? [];
}

export function setNodeCodes(view, node, codes) {
  view.collections ??= {};
  if (codes.length) view.collections[node.id] = codes;
  else delete view.collections[node.id];
}

export function collectOrders(node, view, rules, temporary, decisions) {
  const codes = nodeCodes(view, node);
  const selected = new Set(codes);
  const rows = node.rows.filter(r => selected.has(r.productCode)).sort((a,b) => a.line-b.line);
  const present = new Set(rows.map(r => r.productCode));
  const activeCodes = codes.filter(code => present.has(code));
  const groups = remarkGroups(rows,rules,temporary,decisions);
  const assigned = new Map();
  const mismatches = new Set();
  for (const group of groups) {
    group.rows = group.rows.filter(row => {
      if (assigned.has(row.orderId)) {
        if (assigned.get(row.orderId) !== group.remark) mismatches.add(row.orderId);
        return false;
      }
      assigned.set(row.orderId,group.remark);
      return true;
    });
  }
  let blocked = '';
  if (groups.some(g => g.conflict)) blocked = '所选商品存在待确认的备注，请先在商品节点确认，再复制汇集结果。';
  else if (mismatches.size) blocked = '以下订单在所选商品间的备注不同，请核对对应商品或调整汇集范围：'+[...mismatches].join('、');
  return {activeCodes, items:rows.length, orders:assigned.size, groups:groups.filter(g=>g.rows.length), blocked};
}
