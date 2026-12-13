// Split source profits by line type. Each row contributes to exactly one group.
// Expense fields (including transfer fees already in logistics) are never subtracted again.
const names = {
  sale: '正向销售',
  reverse: '退货',
  interest: '资金利息调整',
  transfer: '调拨费调整',
  penalty: '平台扣罚调整',
  other: '其他明细'
};

function groupKey(type, interest, transfer, penalty) {
  if (type === '正向订单') return 'sale';
  if (type === '逆向订单') return 'reverse';
  if (type !== '调整列') return 'other';
  const matches = [interest && 'interest', transfer && 'transfer', penalty && 'penalty'].filter(Boolean);
  return matches.length === 1 ? matches[0] : 'other';
}

export function recordDaily(state, type, fields) {
  const key = groupKey(type, fields.interest, fields.transfer, fields.penalty);
  const groups = state.dailyGroups ??= {};
  const group = groups[key] ??= { count: 0, trade: 0, fulfillment: 0, department: 0 };
  group.count++;
  for (const metric of ['trade', 'fulfillment', 'department']) {
    if (fields[metric] === null) group[metric] = null;
    else if (group[metric] !== null) group[metric] += fields[metric];
  }
}

function yuan(amount) {
  return amount === null ? null : amount / 100;
}

export function dailyAnalysis(state, amounts, legacyLoss) {
  const groups = state.dailyGroups || {};
  const breakdown = Object.keys(names).filter(key => groups[key]).map(key => {
    const group = groups[key];
    return {
      key, label: names[key], count: group.count,
      trade: yuan(group.trade), fulfillment: yuan(group.fulfillment), department: yuan(group.department)
    };
  });

  // A daily note describes evidence in a loss-making scope, never a new profit metric.
  const adverse = group => group && (
    (amounts.fulfillment <= -0.5 && group.fulfillment < 0) ||
    (amounts.department <= -0.5 && group.department < 0)
  );
  const tags = [];
  if (legacyLoss) {
    const lowTrade = groups.sale?.trade < 0 && adverse(groups.sale);
    const returnLoss = adverse(groups.reverse);
    if (lowTrade) tags.push('进销低');
    // Interest can offset a return. The signed breakdown shows its actual direction.
    if (!lowTrade && groups.interest && returnLoss && groups.sale) tags.push('资金利息调整');
    if (returnLoss) tags.push('退货亏损');
    if (!tags.length && adverse(groups.transfer) && !groups.interest && !groups.penalty) {
      tags.push('调拨费调整');
    }
    if (!tags.length) tags.push(...legacyLoss.split('+'));
  }
  return { summary: tags.join('+'), breakdown };
}
