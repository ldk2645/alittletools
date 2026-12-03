const $ = id => document.getElementById(id);
const pageSize = 80;
const collator = new Intl.Collator('zh-CN', { numeric: true });

export function setupProductFilter({ cards, preferences, save, refresh, toast }) {
  let options, selected, changes, names, hiddenSets, exceptionNames, matches, page, saving;
  const dialog = $('productDialog');
  const global = () => $('productScope').value === 'all';
  const targets = () => options.filter(c => global() || selected.has(c.fileId));

  function checkbox(text, checked, handler, mixed = false) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked; input.indeterminate = mixed;
    input.addEventListener('change', () => handler(input.checked));
    label.append(input, document.createTextNode(text));
    return label;
  }
  function rebuild() {
    const relevant = targets();
    $('productFiles').hidden = global();
    const allNames = new Set();
    hiddenSets = []; exceptionNames = new Set();
    if (global()) {
      const prefs = preferences();
      hiddenSets.push(new Set(prefs.hidden));
      prefs.hidden.forEach(n => allNames.add(n));
      for (const rule of Object.values(prefs.files)) {
        for (const n of [...(rule.hide || []), ...(rule.show || [])]) { allNames.add(n); exceptionNames.add(n); }
      }
    }
    for (const card of relevant) {
      hiddenSets.push(new Set(card.products.hidden));
      for (const n of [...card.products.values, ...card.products.hidden]) allNames.add(n);
    }
    for (const n of changes.keys()) if (!allNames.has(n)) changes.delete(n);
    names = [...allNames].sort(collator.compare);
    updateMatches();
  }
  function updateMatches() {
    const query = $('productSearch').value.trim().toLocaleLowerCase();
    matches = names.filter(n => (n || '（空白）').toLocaleLowerCase().includes(query));
    page = 0; draw();
  }
  function draw() {
    const list = $('productList'), chunk = matches.slice(page * pageSize, (page + 1) * pageSize);
    list.replaceChildren(...chunk.map(name => {
      const hidden = hiddenSets.filter(set => set.has(name)).length;
      const mixed = !changes.has(name) && (exceptionNames.has(name) || (hidden > 0 && hidden < hiddenSets.length));
      return checkbox(name || '（空白）', changes.get(name) ?? hidden === 0, value => {
        changes.set(name, value); updateHint();
      }, mixed);
    }));
    if (!chunk.length) list.textContent = targets().length ? '没有匹配的商品' : '请先勾选文件';
    list.scrollTop = 0;
    $('productCount').textContent = '匹配 ' + matches.length + ' 项';
    $('productPage').textContent = (page + 1) + ' / ' + (Math.ceil(matches.length / pageSize) || 1);
    $('productPrev').disabled = page === 0;
    $('productNext').disabled = (page + 1) * pageSize >= matches.length;
    $('productShow').disabled = $('productHide').disabled = !matches.length;
    updateHint();
  }
  function updateHint() {
    $('productApply').disabled = saving || !changes.size || !targets().length;
    $('productHint').textContent = changes.size ? '待保存 ' + changes.size + ' 项 · ' + (global() ? '全部文件' : targets().length + ' 个文件') : '半选表示各文件设置不同，保存后重启仍生效。';
  }
  function renderTargets() {
    $('productFiles').replaceChildren(...options.map(card => checkbox(card.fileName, selected.has(card.fileId), value => {
      if (value) selected.add(card.fileId); else selected.delete(card.fileId);
      rebuild();
    })));
  }
  $('productScope').addEventListener('change', rebuild);
  $('productSearch').addEventListener('input', updateMatches);
  for (const [id, visible] of [['productShow', true], ['productHide', false]]) {
    $(id).addEventListener('click', () => { for (const name of matches) changes.set(name, visible); draw(); });
  }
  $('productPrev').addEventListener('click', () => { page--; draw(); });
  $('productNext').addEventListener('click', () => { page++; draw(); });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  $('productApply').addEventListener('click', async () => {
    if (saving || !changes.size || !targets().length) return;
    saving = true; $('productFieldset').disabled = dialog.querySelector('.close-dialog').disabled = true; updateHint();
    try {
      await save({ type: 'products', files: global() ? 'all' : targets().map(c => c.fileName),
        changes: [...changes].map(([name, visible]) => ({ name, visible })) });
      dialog.close(); await refresh(); toast('商品筛选已保存到本机');
    } catch (error) { $('productHint').textContent = error.message; }
    finally { saving = false; $('productFieldset').disabled = dialog.querySelector('.close-dialog').disabled = false; $('productApply').disabled = false; }
  });
  return function open(fileId) {
    options = cards().filter(c => c.products?.field);
    if (!options.length) return toast('当前工作表中没有可筛选的商品列。', true);
    selected = new Set(fileId === 'all' ? options.map(c => c.fileId) : [fileId]);
    changes = new Map(); saving = false;
    $('productScope').value = fileId === 'all' ? 'all' : 'files'; $('productSearch').value = '';
    renderTargets(); rebuild(); dialog.showModal();
  };
}
