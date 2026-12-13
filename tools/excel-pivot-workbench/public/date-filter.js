const $ = id => document.getElementById(id);

export function setupDateFilter(visibleCards, apply) {
  const field = $('dateField'), start = $('dateStart'), end = $('dateEnd');
  const dialog = $('dateDialog'), error = $('dateError');
  const shortcuts = [...dialog.querySelectorAll('[data-days]')];
  let fields;

  function ranges() {
    const cards = visibleCards();
    const current = cards.map(c => c.config?.dateRange);
    const mixed = new Set(current.map(r => JSON.stringify(r))).size > 1;
    return { cards, mixed, active: current.some(Boolean), range: mixed ? null : current[0] };
  }

  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }

  function selectShortcut(selected) {
    for (const button of shortcuts) button.setAttribute('aria-pressed', String(button === selected));
    showError();
  }

  function updateField() {
    const { min, max } = fields.get(field.value) || {};
    $('dateInfo').textContent = max ? '数据范围　' + min + ' 至 ' + max : '此列没有有效日期，请切换字段。';
    shortcuts.forEach(button => { button.disabled = !max; });
    $('dateApply').disabled = !max;
    selectShortcut(null);
  }

  $('dateTools').addEventListener('click', () => {
    const { cards, mixed, active, range } = ranges();
    const scope = cards.length === 1 ? cards[0].fileName : '全部 ' + cards.length + ' 个文件';
    $('dateScope').textContent = '应用到' + scope + (mixed ? '，将替换各文件的日期条件。' : '，仅本次导入有效。');
    $('dateClear').disabled = !active;
    fields = new Map();
    field.replaceChildren();
    const schemas = cards.map(c => c.schema?.headers || []);
    for (const { name } of schemas[0] || []) {
      const headers = schemas.map(h => h.find(item => item.name === name));
      if (!headers.every(Boolean) || !headers.some(h => h.dates)) continue;
      const valid = headers.map(h => h.dates).filter(d => d?.count);
      fields.set(name, { min: valid.map(d => d.min).sort()[0], max: valid.map(d => d.max).sort().at(-1) });
      field.add(new Option(name, name));
    }
    $('dateFields').hidden = !fields.size;
    start.value = range?.start || '';
    end.value = range?.end || '';
    if (fields.size) {
      field.value = [range?.field, '下单时间', ...fields.keys()].find(name => fields.get(name)?.max) || field.value;
      updateField();
    } else {
      $('dateApply').disabled = true;
      showError(cards.length > 1 ? '没有共同的日期字段，请切换到单个文件筛选。' : '没有识别到日期字段，请检查工作表与表头。');
    }
    dialog.showModal();
  });

  field.addEventListener('change', updateField);
  for (const input of [start, end]) input.addEventListener('input', () => selectShortcut(null));
  for (const button of shortcuts) button.addEventListener('click', () => {
    const last = fields.get(field.value).max;
    const first = new Date(last + 'T00:00:00Z');
    first.setUTCDate(first.getUTCDate() - Number(button.dataset.days) + 1);
    start.value = first.toISOString().slice(0, 10);
    end.value = last;
    selectShortcut(button);
  });
  $('dateForm').addEventListener('submit', event => {
    event.preventDefault();
    if ($('dateApply').disabled) return;
    if (!start.value && !end.value) return showError('请至少选择一个日期，或点击「清除日期」。');
    if (start.value && end.value && start.value > end.value) return showError('开始日期不能晚于结束日期。');
    dialog.close();
    apply({ field: field.value, start: start.value, end: end.value });
  });
  $('dateClear').addEventListener('click', () => { dialog.close(); apply(null); });

  return function updateDateLabel() {
    const { active, mixed, range } = ranges();
    $('dateLabel').textContent = mixed ? '日期 · 分别设置' : active ? '日期 · 已筛选' : '日期筛选';
    $('dateTools').classList.toggle('active', active);
    $('dateTools').title = range ? range.field + ' ' + (range.start || '不限') + ' 至 ' + (range.end || '不限') : '';
  };
}
