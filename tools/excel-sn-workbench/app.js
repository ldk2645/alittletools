'use strict';
const $ = id => document.getElementById(id);
const bridge = window.chrome.webview;
const send = (action, data = {}) => bridge.postMessage({action, ...data});
const input = $('code'), dialog = $('dialog');
let files = [], busy = true, historyRows = [], filter = 'all', counts = {all:0, yes:0, miss:0};
let pending = null, timer, lastTime = 0, burst = 0;
const fmt = n => n.toLocaleString('zh-CN');
let view = 'log', page = 1, request = 0, progress = {}, preview = [];
const choice = $('choice');
const exportDialog = $('exportDialog');
let exporting = false;
function updateExportButtons() {
  $('export').disabled = busy || (!counts.yes && !progress.done);
  $('saveCopy').disabled = $('writeBack').disabled = exporting ||
    !(progress.manual || ($('includeMarked').checked && progress.marked));
  $('saveLog').disabled = $('closeExport').disabled = $('includeMarked').disabled = exporting;
}
function exportStatus(message, warn=false) {
  const status = $('exportStatus');
  status.hidden = !message;
  status.classList.toggle('warn',warn);
  status.textContent = message || '';
  status.scrollTop = 0;
  if (message) status.scrollIntoView({block:'nearest'});
}
$('export').onclick = () => {
  clearTimeout(timer);
  $('exportSummary').textContent = '已录入 '+fmt(progress.done)+' 个 SN　·　匹配录入 '+fmt(progress.manual)+'　·　重复码标记 '+fmt(progress.marked);
  $('markOption').hidden = !progress.marked;
  $('includeMarked').checked = false;
  updateExportButtons();
  exportStatus(progress.done ? '' : '当前表格中没有已录入 SN，仍可导出历史匹配记录。');
  exportDialog.showModal();
};
$('includeMarked').onchange = updateExportButtons;
$('closeExport').onclick = () => exportDialog.close();
exportDialog.oncancel = e => { if (exporting) e.preventDefault(); };
exportDialog.onclose = focusCode;
for (const [id,mode] of Object.entries({saveLog:'log',saveCopy:'copy',writeBack:'original'})) {
  $(id).onclick = () => {
    exporting=true;
    updateExportButtons();
    exportStatus('正在准备导出，请稍候…');
    send('export',{mode,includeMarked:$('includeMarked').checked});
  };
}
let voiceOn = false, voiceTimer;
function voiceStatus({enabled,message}) {
  voiceOn = enabled;
  $('listen').hidden = !enabled;
  $('voice').disabled = false;
  $('voice').setAttribute('aria-checked',String(enabled));
  clearTimeout(voiceTimer);
  $('voiceNotice').hidden = !message;
  if (message) {
    $('voiceNotice').textContent = message;
    voiceTimer = setTimeout(()=>{ $('voiceNotice').hidden=true; },7500);
  }
}
$('voice').onclick = () => {
  $('voice').disabled = true;
  send('voice',{enabled:!voiceOn});
  focusCode();
};
$('listen').onclick = () => { if (voiceOn) send('listen'); focusCode(); };
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+id);
  svg.append(use);
  return svg;
}
function focusCode() {
  if (!choice.open && !dialog.open && !exportDialog.open && !input.disabled) input.focus({preventScroll:true});
}
function reset() {
  clearTimeout(timer);
  lastTime = burst = 0;
  input.value = '';
}
function lock(value) {
  busy = value;
  updateExportButtons();
  $('addFiles').disabled = busy;
  $('duplicateMode').disabled = busy;
  $('clearFiles').disabled = input.disabled = $('verify').disabled = $('paste').disabled = busy || !files.length;
  for (const btn of $('files').querySelectorAll('button')) btn.disabled = busy;
  input.placeholder = busy ? '正在读取表格…' : files.length ? '扫描或输入 SN 串码' : '请先导入 Excel 表格';
  if (!busy) focusCode();
}
function ask(title, text, action) {
  clearTimeout(timer);
  pending = action;
  $('topic').textContent = title;
  $('content').textContent = text;
  $('ok').textContent = action ? '确认清空' : '知道了';
  $('cancel').hidden = !action;
  dialog.showModal();
  (action ? $('cancel') : $('ok')).focus();
}
$('ok').onclick = () => { dialog.close(); pending?.(); };
$('cancel').onclick = () => dialog.close();
dialog.onclose = focusCode;
$('help').onclick = () => ask('使用帮助', [
  '1. 导入一个或多个 Excel 文件。程序会查找各工作表中的 SN、SN码、串码或序列号列。重复导入同一路径会更新数据。',
  '2. 使用键盘模式的扫码枪，建议设置回车或 Tab 结尾。窗口内按英文键位读取。高速连续输入至少 6 位后，停顿 350 毫秒也会自动核验。手输或粘贴可按回车，Esc 清空输入。',
  '3. 按完整串码匹配，忽略大小写、首尾空白和全半角差异，保留斜杠与前导零。绿色表示已匹配，红色表示未匹配。多处命中会列出所有来源。',
  '4. 打开「未录入」查看剩余 SN 和商品信息。已匹配的串码只计一次。在「已录入」中可区分实际扫码和重复码标记。',
  '5. 「去重」保留每个 SN 一份。「标记为已录入」将全部重复码计入进度。左下角可重新选择，实际匹配过的串码会保留。',
  '6. 移除表格会重算进度。清空记录会重置录入进度和重复码标记。关闭窗口后清空本次数据。',
  '7. 顶部「语音播报」开启后，匹配成功会读出“已匹配”、文件名和工作表名。未匹配时静音。关闭开关可立即停止播报。',
  '8. 在「导出日志」中保存成功匹配记录和商品清单，或将 SN 追加到对应 Excel。另存副本保留原表，写回原表会先保留备份。'
].join('\n\n'));
$('addFiles').onclick = () => {clearTimeout(timer);send('pick');};
$('clearFiles').onclick = () => ask('清空核验表格？','将移除所有表格并重置录入进度，保留历史核验记录和原始文件。', () => {lock(true);send('clear');});
$('clearLog').onclick = () => ask('清空核验记录并重置进度？','将清空本次记录和计数，所有 SN 都会回到未录入。已导入的表格会保留。', () => {
  lock(true); send('resetProgress');
});
function updateProgress(data) {
  progress = data;
  updateExportButtons();
  $('unique').textContent = fmt(data.total);
  $('entered').textContent = $('doneCount').textContent = fmt(data.done);
  $('openCount').textContent = fmt(data.total-data.done);
  $('repeatCount').textContent = fmt(data.duplicates);
  $('meter').max = data.total || 1;
  $('meter').value = data.done;
  $('breakdown').textContent = data.total ? '匹配录入 '+fmt(data.manual)+' · 重复码标记 '+fmt(data.marked) : '按完整串码去重统计';
  $('duplicateMode').hidden = document.querySelector('[data-view=duplicates]').hidden = !data.duplicates;
  $('duplicateMode').textContent = '重复 SN · '+ (data.markDuplicates ? '标记为已录入' : '去重') +'　更改';
  $('clearLog').disabled = !historyRows.length && !data.done;
}
function chooseMode() {
  clearTimeout(timer);
  $('choiceTitle').textContent = '发现 '+fmt(progress.duplicates)+' 个重复 SN';
  const left = progress.total-progress.manual;
  $('dedup').lastElementChild.textContent = '同一码只需扫一次，剩余 '+fmt(left)+' 个待录入';
  $('mark').lastElementChild.textContent = '重复码直接计入进度，剩余 '+fmt(left-progress.duplicates+progress.scannedDuplicates)+' 个待录入';
  $('choiceSummary').textContent = '合并后共 '+fmt(progress.total)+' 个不同 SN。以下为重复示例，完整明细可在「重复 SN」中查看。';
  $('examples').replaceChildren(...preview.map(({code,times,locations})=>{
    const line = el('div');
    line.append(el('strong',code+'　× '+fmt(times)),el('small',locations.join('；')));
    return line;
  }));
  choice.showModal();
  $(progress.markDuplicates ? 'mark' : 'dedup').focus();
}
$('duplicateMode').onclick = chooseMode;
choice.onclose = focusCode;
for (const id of ['dedup','mark']) $(id).onclick = () => {
  lock(true); choice.close(); send('duplicateMode',{mark:id==='mark'});
};
function refreshList(rewind=false) {
  if (view==='log') return;
  if (rewind) $('inventory').scrollTop = 0;
  send('remaining',{view,request:++request,page,fileId:Number($('fileScope').value)});
}
function switchView(next) {
  view = next;
  const log = view==='log';
  if (log || !files.length) setExpanded(false);
  for (const btn of document.querySelectorAll('[data-view]')) btn.setAttribute('aria-pressed',String(btn.dataset.view===view));
  $('historyNav').hidden = $('scroll').hidden = $('clearLog').hidden = !log;
  $('inventory').hidden = $('fileScope').hidden = $('pager').hidden = log;
  page = 1; refreshList(true); focusCode();
}
for (const btn of document.querySelectorAll('[data-view]')) btn.onclick = () => switchView(btn.dataset.view);
function setExpanded(expanded) {
  document.body.classList.toggle('expanded',expanded);
  $('expand').setAttribute('aria-pressed',String(expanded));
  $('expand').textContent = expanded ? '收起清单' : '展开清单';
}
$('expand').onclick = () => {setExpanded(!document.body.classList.contains('expanded'));focusCode();};
$('fileScope').onchange = () => {page=1;refreshList(true);focusCode();};
$('prev').onclick = () => {page--;refreshList(true);focusCode();};
$('next').onclick = () => {page++;refreshList(true);focusCode();};
function showList(data) {
  if (data.request!==request || data.view!==view) return;
  page = data.page;
  $('prev').disabled = page<=1;
  $('next').disabled = page>=data.pages;
  $('page').textContent = page+' / '+data.pages;
  $('listCount').textContent = '共 '+fmt(data.count)+' 个 SN';
  const fragment = document.createDocumentFragment();
  for (const item of data.items) {
    item.lines.forEach(({file,name,sheet,rows,info},i)=>{
      const tr = el('tr');
      if (!i) {
        const sn = el('td'); sn.rowSpan = item.lines.length;
        sn.append(el('strong',item.code));
        if (view!=='open') sn.append(el('small',{scan:'匹配录入',mark:'重复码标记',open:'未录入'}[item.state],item.state));
        tr.append(sn);
      }
      const desc = el('td'), src = el('td');
      const label = [...new Set([info.name,info.model,info.spec].filter(Boolean))].join(' · ');
      desc.append(el('div',label || '原表未填写',label?'':'muted'));
      const detail = [info.category,info.brand].filter(Boolean).join(' · ');
      if (detail) desc.append(el('small',detail));
      const sameName = files.some(f=>f.name===name && f.file!==file);
      src.title = file;
      src.append(el('div',sameName?file:name),el('small',sheet+' · 第 '+rows.join('、')+' 行'));
      if (info.company) src.append(el('small',info.company));
      tr.append(desc,el('td',info.note || '—'),src);
      fragment.append(tr);
    });
  }
  $('items').replaceChildren(fragment);
  $('emptyList').hidden = !!data.count;
  $('emptyList').textContent = files.length ? ({open:'已全部录入',done:'暂未录入任何 SN',duplicates:'没有重复 SN'}[view]) : '请先导入 Excel 表格';
}
function standby(reading = false) {
  const result = $('result'), box = el('div');
  const title = reading ? '正在导入' : files.length ? '等待扫码' : '等待导入表格';
  const hint = reading ? '正在读取各工作表的 SN 列，请稍候' : files.length ?
    '扫描后自动核验，也可手动输入并按回车' : '点击左侧「导入 Excel」，可以一次选择多个文件';
  box.append(el('h2',title), el('div',hint,'hint'));
  result.className = 'result';
  result.replaceChildren(icon(reading || !files.length ? 'file' : 'scan'),box);
}
function showFiles(data) {
  files = data.files;
  $('amount').textContent = files.length;
  preview = data.preview;
  updateProgress(data);
  const scope = $('fileScope'), previous = scope.value;
  scope.replaceChildren(new Option('全部表格','0'),...files.map(f=>new Option(files.some(b=>b.id!==f.id&&b.name===f.name)?f.file:f.name,String(f.id))));
  if (files.some(f=>String(f.id)===previous)) scope.value = previous;
  $('errors').hidden = !data.errors.length;
  $('errors').textContent = data.errors.join('\n');
  const list = $('files');
  list.replaceChildren();
  if (!files.length) {
    const empty = el('div',null,'empty');
    empty.append(icon('file'),el('span','尚未导入表格'));
    list.append(empty);
  }
  for (const f of files) {
    const item = el('div',null,'book'), desc = el('div'), remove = el('button','×','link');
    desc.title = f.file;
    desc.append(el('strong',f.name),el('small',f.sheets+' 张工作表 · '+fmt(f.count)+' 条记录'));
    if (files.some(b => b.id !== f.id && b.name === f.name)) desc.append(el('small',f.file));
    if (f.skipped) desc.append(el('small',f.skipped+' 个值无法识别，请检查原表','warn'));
    if (f.ignored.length) desc.append(el('small','无有效 SN，已跳过 '+f.ignored.join('、'),'warn'));
    remove.title = '移除 '+f.name;
    remove.setAttribute('aria-label',remove.title);
    remove.onclick = () => {lock(true);send('remove',{id:f.id});};
    item.append(icon('file'),desc,remove);
    list.append(item);
  }
  reset(); lock(false); standby();
  switchView(view==='duplicates' && !data.duplicates ? 'open' : view);
  if (data.choose) chooseMode();
}
function sources(hits) {
  const list = el('div',null,'sources');
  for (const h of hits) {
    const line = el('div');
    line.title = h.file;
    const same = hits.some(b => b.file !== h.file && b.name === h.name);
    line.append(el('strong',same ? h.file : h.name),el('small',h.sheet+' · 第 '+h.rows.join('、')+' 行'));
    list.append(line);
  }
  return list;
}
function rowFor(r) {
  const tr = el('tr'), label = el('td'), source = el('td');
  label.append(el('span',r.title,r.kind));
  source.append(r.hits.length ? sources(r.hits) : el('span','—','muted'));
  tr.append(el('td',r.time),el('td',r.code),label,source);
  return tr;
}
function showRows(kind, fresh) {
  const rows = $('rows');
  if (fresh && filter === kind) {
    rows.prepend(rowFor(fresh));
    if (rows.children.length > 500) rows.lastChild.remove();
  } else {
    filter = kind;
    rows.replaceChildren(...historyRows.filter(r => kind === 'all' || r.kind === kind).map(rowFor));
  }
  for (const btn of document.querySelectorAll('[data-filter]')) {
    btn.setAttribute('aria-pressed',String(btn.dataset.filter === kind));
    $(btn.dataset.filter).textContent = fmt(counts[btn.dataset.filter]);
  }
  $('noRows').hidden = !!rows.children.length;
  $('clearLog').disabled = !historyRows.length && !progress.done;
  $('scroll').scrollTop = 0;
  focusCode();
}
for (const btn of document.querySelectorAll('[data-filter]')) btn.onclick = () => showRows(btn.dataset.filter);
function showResult(r) {
  const ok = !!r.hits.length, box = el('div'), result = $('result');
  r.kind = ok ? 'yes' : 'miss';
  r.title = ok ? '已匹配' : '未匹配';
  r.time = new Date().toTimeString().slice(0,8);
  box.append(el('h2',r.title+(r.duplicate?' · 已录入':'')),el('div',r.code,'sn'));
  result.className = 'result '+r.kind;
  result.replaceChildren(icon(ok ? 'check':'no'),box,ok ? sources(r.hits):el('div','已导入的表格中没有此串码','sources'));
  counts.all++; counts[r.kind]++;
  historyRows.unshift(r);
  if (historyRows.length > 500) historyRows.pop();
  updateProgress(r);
  showRows('all',r);
  if (ok) {
    if (voiceOn) send('announce',{text:r.announcement});
    refreshList();
  }
}
function submit() {
  if (input.disabled || dialog.open || choice.open || exportDialog.open) return;
  const code = input.value.trim();
  reset(); focusCode();
  if (code) send('scan',{code});
}
$('verify').onclick = submit;
$('paste').onclick = () => {clearTimeout(timer);send('paste');};
function update(value, caret) {
  input.value = value;
  focusCode();
  input.setSelectionRange(caret,caret);
  input.scrollLeft = caret === value.length ? input.scrollWidth : input.scrollLeft;
}
// Use the US physical key positions, even if the selected Windows IME is Chinese.
const punct = {
  Slash:'/?', Backslash:'\\|', Minus:'-_', Equal:'=+', Period:'.>', Comma:',<',
  Semicolon:';:', Quote:"'\"", BracketLeft:'[{',BracketRight:']}',Backquote:'\x60~',Space:'  ',
  NumpadDivide:'//',NumpadMultiply:'**',NumpadAdd:'++',NumpadSubtract:'--',NumpadDecimal:'..'
};
function physical(e) {
  const c = e.code, s = +e.shiftKey;
  if (/^Key[A-Z]$/.test(c)) return e.shiftKey !== e.getModifierState('CapsLock') ? c[3] : c[3].toLowerCase();
  if (/^Digit\d$/.test(c)) return s ? ')!@#$%^&*('[+c[5]] : c[5];
  if (/^Numpad\d$/.test(c)) return c[6];
  return punct[c]?.[s] ?? (/^[ -~]$/.test(e.key) ? e.key : '');
}
document.addEventListener('keydown', e => {
  if (dialog.open || choice.open || exportDialog.open || input.disabled || e.altKey || e.metaKey) return;
  if (e.ctrlKey) {
    if (e.code === 'KeyV') { e.preventDefault(); $('paste').click(); }
    return;
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Tab') {
    if (input.value || (e.code !== 'Tab' && e.target === input)) { e.preventDefault(); submit(); }
    return;
  }
  if (e.code === 'Escape') { if (!input.value) setExpanded(false); reset(); focusCode(); return; }
  const ch = physical(e);
  if (!ch && !['Backspace','Delete'].includes(e.code)) {
    if (['ArrowLeft','ArrowRight','Home','End'].includes(e.code)) clearTimeout(timer);
    return;
  }
  if (e.target.tagName === 'BUTTON' && e.code === 'Space') return;
  e.preventDefault(); clearTimeout(timer);
  let a = input.selectionStart, b = input.selectionEnd;
  if (a === b && !ch) {
    if (e.code === 'Backspace') a = Math.max(0,a-1);
    else b++;
  }
  update(input.value.slice(0,a)+ch+input.value.slice(b),a+ch.length);
  const now = performance.now();
  burst = !ch ? 0 : now-lastTime < 85 ? burst+1 : 1;
  lastTime = now;
  if (burst >= 6 && burst === input.value.length) timer = setTimeout(submit,350);
},true);
bridge.addEventListener('message', ({data}) => {
  switch (data.type) {
    case 'exported':
      exporting=false;
      updateExportButtons();
      exportStatus(data.cancelled ? '' : data.message,!data.ok);
      break;
    case 'voice': voiceStatus(data); break;
    case 'loading': reset(); lock(true); standby(true); break;
    case 'cancel': focusCode(); break;
    case 'library': showFiles(data); break;
    case 'remaining': showList(data); break;
    case 'progress': updateProgress(data); lock(false); refreshList(); break;
    case 'resetProgress':
      historyRows = []; counts = {all:0,yes:0,miss:0};
      updateProgress(data); lock(false); reset(); showRows('all'); standby(); refreshList(true); break;
    case 'paste': {
      const text = data.code.trim();
      if (/[\r\n\t]/.test(text)) { ask('请一次粘贴一个串码','复制的内容包含多行或多列。'); break; }
      reset(); update(text,text.length); break;
    }
    case 'result': showResult(data); break;
    case 'error':
      if (exporting) { exporting=false; updateExportButtons(); exportStatus(data.message,true); }
      else { lock(false); ask('无法核验',data.message); }
      break;
    case 'fatal': exporting=false; exportDialog.close(); lock(true); ask('核验服务已停止','请关闭并重新打开工作台，重新导入表格。'); break;
  }
});
window.addEventListener('focus',focusCode);
standby();
send('ready');
