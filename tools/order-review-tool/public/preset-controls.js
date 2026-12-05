import {$, el, label, modal, notify, safe} from './dom.js';

const newValue = '+new';
export function presetControls(getList, getView, save, apply) {
  let selected = '';
  const picker = $('presets');
  function render() {
    const list = getList();
    if (!list.some(p => p.id === selected)) selected = '';
    picker.replaceChildren(new Option(list.length ? '选择已有方案' : '暂无已保存方案', ''),
      ...list.map(p => new Option(p.name, p.id)), new Option('＋ 新建方案…', newValue));
    picker.value = selected;
    for (const key of ['applyPreset','updatePreset','deletePreset']) $(key).disabled = !selected;
  }
  function editor(existing) {
    const body = modal(existing ? '修改审单方案' : '新建审单方案');
    const form = el('form', undefined, 'form');
    const name = el('input');
    name.required = true;
    name.value = existing?.name || '';
    name.placeholder = '例如：京东国补复核';
    const hint = el('p', '保存当前筛选、分组、展开状态和各节点各自选中的汇集编码。');
    const error = el('p', '', 'warn'); error.hidden = true; error.setAttribute('role','alert');
    const submit = el('button', existing ? '保存修改' : '创建方案', 'primary');
    submit.type = 'submit';
    form.append(label('方案名称', name), hint, error, submit); body.append(form);
    name.focus(); name.select();
    form.onsubmit = async event => {
      event.preventDefault();
      const title = name.value.trim();
      if (!title) {name.setCustomValidity('请输入方案名称'); name.reportValidity(); return;}
      const list = getList();
      if (list.some(p => p.id !== existing?.id && p.name === title)) {
        error.textContent = '已有同名方案，请换一个名称或修改已有方案。'; error.hidden = false; return;
      }
      submit.disabled = true;
      try {
        const item = {id: existing?.id || crypto.randomUUID(), name: title, view: structuredClone(getView())};
        await save(existing ? list.map(p => p.id === item.id ? item : p) : [...list, item]);
        selected = item.id; render(); $('dialog').close(); notify('已保存方案「'+title+'」');
      } catch (e) {error.textContent = e.message; error.hidden = false;}
      finally {submit.disabled = false;}
    };
    name.oninput = () => {name.setCustomValidity(''); error.hidden = true;};
  }
  const current = () => getList().find(p => p.id === selected);
  picker.onchange = () => {
    if (picker.value === newValue) {picker.value = selected; editor(null); return;}
    selected = picker.value; render();
  };
  $('newPreset').onclick = () => editor(null);
  $('updatePreset').onclick = () => editor(current());
  $('applyPreset').onclick = () => safe(async () => {const p=current(); if(p){await apply(p.view);notify('已应用「'+p.name+'」');}});
  $('deletePreset').onclick = () => safe(async () => {const p=current(); if(p && confirm('删除方案「'+p.name+'」？')) await save(getList().filter(x => x.id !== p.id));});
  return render;
}
