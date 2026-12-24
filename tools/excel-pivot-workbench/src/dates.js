// Compare calendar days as written in Excel. Local timezone conversion would shift midnight.
export const date1904 = Symbol('1904 date system');
const dayMs = 86400000;
const dateHeader = /日期|时间|年月日|(?:下单|付款|发货|签收|交易|支付|创建|完成|收货)日|date|time/i;

export function calendarDay(value, field, use1904 = false) {
  if (value instanceof Date) return Number.isFinite(+value) ? value.toISOString().slice(0, 10) : '';
  if (typeof value === 'number' && value < 3000000) {
    if (!dateHeader.test(field) || value < (use1904 ? 0 : 1)) return '';
    const serial = Math.floor(value);
    if (!use1904 && serial === 60) return ''; // Excel's fictitious 1900-02-29.
    const epoch = use1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    const date = new Date(epoch + serial * dayMs);
    return date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : '';
  }
  const text = String(value ?? '').trim();
  const compact = dateHeader.test(field) && /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  const match = compact || /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T\s]+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (!match || +match[1] < 1000) return '';
  const [, year, month, day] = match;
  const iso = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
  return new Date(Date.UTC(+year, +month - 1, +day)).toISOString().slice(0, 10) === iso ? iso : '';
}

export function dateStats(records, field) {
  const named = dateHeader.test(field);
  let min = '', max = '', count = 0;
  for (const row of records) {
    const value = row[field];
    if (!named && !(value instanceof Date) && !(typeof value === 'string' && /^\d{4}[-/.年]/.test(value))) continue;
    const day = calendarDay(value, field, row[date1904]);
    if (!day) continue;
    if (!min || day < min) min = day;
    if (day > max) max = day;
    count++;
  }
  return count || named ? { min, max, count } : null;
}

export function matchesDate(row, range, stats) {
  if (!range) return true;
  const day = calendarDay(row[range.field], range.field, row[date1904]);
  if (!day) {
    if (stats) stats.missing++;
    return false;
  }
  return (!range.start || day >= range.start) && (!range.end || day <= range.end);
}
