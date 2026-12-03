export function fitWidths(preferred, minimum, flexible, available) {
  const target = Math.max(available, minimum.reduce((sum, width) => sum + width, 0));
  const widths = preferred.map((width, i) => Math.max(width, minimum[i]));
  let difference = target - widths.reduce((sum, width) => sum + width, 0);
  if (difference > 0) {
    const total = widths.reduce((sum, width, i) => sum + (flexible[i] ? width : 0), 0);
    if (total) widths.forEach((width, i) => { if (flexible[i]) widths[i] += difference * width / total; });
    else widths[widths.length - 1] += difference;
  } else {
    for (let pass = 0; pass < 3 && difference < -0.01; pass++) {
      const room = widths.reduce((sum, width, i) => sum + Math.max(0, width - minimum[i]), 0);
      if (!room) break;
      widths.forEach((width, i) => { widths[i] -= Math.min(width - minimum[i], -difference * Math.max(0, width - minimum[i]) / room); });
      difference = target - widths.reduce((sum, width) => sum + width, 0);
    }
  }
  return widths;
}

export function markStorageKey(card) {
  return 'journal-file-marks-v2:' + card.fingerprint + ':' + JSON.stringify({ sheets: card.selections.map(s => ({ sheetId: s.sheetId, headerRow: s.headerRow })), config: card.result?.config || card.config });
}
