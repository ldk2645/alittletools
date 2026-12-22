'use strict';
const $=id=>document.getElementById(id);
const bridge=window.chrome.webview, input=$('code'), dialog=$('dialog');
let state, busy=true, exporting=false, timer, burst=0, lastTime=0, pending=0, fatal=false;
const send=(action,fields={})=>bridge.postMessage({action,...fields});
const batchName=id=>'批次 #'+String(id).padStart(3,'0');
function focusCode(){ if(!dialog.open&&!input.disabled) input.focus({preventScroll:true}); }
function stopBurst(){clearTimeout(timer);burst=0;}
function reset(){stopBurst();input.value='';}
function feedback(kind,title,detail) {
  $('result').className=kind;
  $('mark').setAttribute('href','#'+({saved:'check',repeat:'history',error:'no',exported:'file'}[kind]||'scan'));
  $('title').textContent=$('title').title=title;
  $('detail').textContent=detail;
}
function standby() {
  feedback('','等待扫码','扫描后按回车或 Tab 录入，记录自动保存在本机。');
}
function controls() {
  const locked=busy||fatal;
  input.disabled=$('save').disabled=$('paste').disabled=locked;
  $('create').disabled=locked||!state?.current.total||!!pending;
  $('export').disabled=locked||exporting||!!pending||!state?.batches.some(b=>b.total);
  $('prev').disabled=locked||!!pending||!(state?.page>1);
  $('next').disabled=locked||!!pending||!(state?.page<state?.pages);
  $('export').lastChild.nodeValue=exporting?'正在导出…':'导出 Excel';
  $('status').textContent=fatal?'存储不可用':pending?'保存中…':state?'本地自动保存':'正在连接…';
}
function ask(topic,content,label,ok,other,danger=false) {
  stopBurst();
  $('topic').textContent=topic;
  $('content').textContent=content;
  $('cancel').hidden=!ok;
  $('other').hidden=!other;
  $('ok').textContent=label;
  $('ok').classList.toggle('danger',danger);
  $('ok').disabled=!!other&&!state.current.total;
  $('cancel').onclick=()=>dialog.close();
  $('ok').onclick=()=>{ dialog.close();ok?.(); };
  $('other').onclick=()=>{dialog.close();other?.();};
  dialog.showModal();
  (ok?$('cancel'):$('ok')).focus();
}
dialog.onclose=()=>{ $('locations').hidden=true; $('content').hidden=false; focusCode(); };
dialog.oncancel=e=>{ if(exporting) e.preventDefault(); };
function change(action,fields={}) {
  if(busy||fatal||pending) return;
  if(input.value && ['select','new'].includes(action)){
    feedback('error','输入框里还有未录入的 SN','请先录入，或按 Esc 清空输入。');focusCode();return;
  }
  stopBurst();busy=true;controls();send(action,fields);
}
$('help').onclick=()=>ask('使用帮助',[
 '1. 使用键盘模式扫码枪，设置回车或 Tab 结尾即可连续扫描。窗口按美式英文键位读取，保留大小写。手动输入或粘贴一条 SN 后按回车，Esc 清空输入。',
 '2. 扫码枪没有结束符时，可勾选自动录入。连续快速输入至少 6 位、停顿 350 毫秒后自动提交。手输时建议关闭。',
 '3. 每次录入都按电脑本地时间保存。同一批次中完全相同的 SN 从第二次起标为重复，仍会导出。误扫可移除单条记录。',
 '4. 新建批次会保留旧记录。点击左侧批次可查看、继续录入和导出。重新打开会回到上次的批次。',
 '5. 记录保存在 EXE 旁的「SN录入运行数据」文件夹。移动程序时请一起移动该文件夹，建议定期导出 Excel 备份。',
 '6. 导出时可选择文件夹或粘贴路径。如果系统限制写入，可点「复制 Excel 文件」，再到可写文件夹按 Ctrl+V。副本保存在程序旁的「Excel导出」文件夹。'
].join('\n\n'),'知道了');
$('create').onclick=()=>ask('新建批次','当前批次的记录会保留，之后可在左侧切换回来。','新建并切换',()=>change('new'));
let directories={}, lastFolder='';
function notice(message='',error=false) {
  $('saveNotice').textContent=message||'包含每次录入的日期时间和重复码，不覆盖已有文件。';
  $('saveNotice').classList.toggle('error',error);
}
function setFolder(folder) {
  $('folder').value=folder;
  $('folder').scrollLeft=$('folder').scrollWidth;
  notice();
}
function savingFile(value) {
  exporting=value;controls();
  for(const el of $('locations').querySelectorAll('input,select,button')) el.disabled=value;
  $('ok').disabled=$('cancel').disabled=$('other').disabled=value;
  $('ok').textContent=value?'正在保存…':'保存 Excel';
}
function suggestName(){
  const now=new Date();
  const stamp=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,19).replace('T','_').replace(/[-:]/g,'');
  const batch=$('scope').value==='all'?'全部批次':'批次'+String(state.current.id).padStart(3,'0');
  $('filename').value='SN录入_'+batch+'_'+stamp;
}
$('scope').onchange=suggestName;
$('program').onclick=()=>setFolder(directories.program);
$('desktop').onclick=()=>setFolder(directories.desktop);
$('browse').onclick=()=>send('browse',{folder:$('folder').value});
$('folder').oninput=$('filename').oninput=()=>notice();
function doExport(copy=false){
  if(exporting) return;
  const folder=$('folder').value.trim().replace(/^"(.*)"$/,'$1');
  const name=$('filename').value.trim().replace(/\.xlsx$/i,'').trim();
  if((!copy&&!folder)||!name) return notice('请填写保存文件夹和文件名。',true);
  savingFile(true);notice('正在生成 Excel，请稍候…');
  send('export',{all:$('scope').value==='all',folder,name,copy});
}
$('export').onclick=()=>{
  const total=state.batches.reduce((s,b)=>s+b.total,0);
  const scope=$('scope');
  scope.options[0].textContent='当前'+batchName(state.current.id)+' · '+state.current.total+' 条';
  scope.options[0].disabled=!state.current.total;
  scope.options[1].textContent='全部批次 · '+total+' 条';
  scope.value=state.current.total?'one':'all';
  $('locations').hidden=false;$('content').hidden=true;
  $('desktop').hidden=!directories.desktop;
  suggestName();
  ask('导出 Excel','','保存 Excel',doExport);
  $('ok').onclick=()=>doExport();
  $('other').hidden=false;
  $('other').textContent='复制 Excel 文件';
  $('other').title='在程序旁的「Excel导出」文件夹生成副本，复制后可在资源管理器中粘贴';
  $('other').onclick=()=>doExport(true);
  setFolder(lastFolder||directories.program);
  scope.focus();
};
$('prev').onclick=()=>change('page',{page:state.page-1});
$('next').onclick=()=>change('page',{page:state.page+1});
$('auto').onchange=()=>{stopBurst();focusCode();};
function element(tag,text,cls) {
  const el=document.createElement(tag);
  if(text!=null) el.textContent=text;
  if(cls) el.className=cls;
  return el;
}
function drawBatches() {
  $('amount').textContent=state.batches.length;
  $('batches').replaceChildren(...state.batches.map(b=>{
    const el=element('button');
    const active=b.id===state.current.id;
    el.classList.toggle('active',active);
    el.setAttribute('aria-pressed',active);
    el.append(element('b',batchName(b.id)),element('span',b.total+' 条'),element('small',b.created.slice(0,19)+' 创建'));
    el.onclick=()=>active?focusCode():change('select',{id:b.id});
    return el;
  }));
  $('batches').querySelector('.active')?.scrollIntoView({block:'nearest'});
}
function summary() {
  const b=state.current;
  $('current').textContent=batchName(b.id);
  $('total').textContent=b.total;
  $('unique').textContent=b.uniq;
  $('repeat').textContent=b.total-b.uniq;
  $('count').textContent=b.total+' 条';
  $('page').textContent=state.page+' / '+state.pages;
  $('empty').hidden=!!b.total;
  $('batches').querySelector('.active span').textContent=b.total+' 条';
  controls();
}
function makeRow(row,n) {
  const tr=element('tr');
  const status=element('td'),action=element('td');
  status.append(element('span',row.repeat?'重复':'已录入',row.repeat?'repeat':''));
  const remove=element('button','移除','link');
  remove.onclick=()=>{
    if(busy||pending||fatal) return;
    if(exporting){feedback('error','正在导出','请在导出完成后移除记录。');return;}
    ask('移除这条记录？',row.sn+'\n'+row.stamp+'\n仅移除本次录入，操作无法撤销。','确认移除',()=>change('remove',{id:row.id,page:state.page}),null,true);
  };
  action.append(remove);
  tr.append(element('td',n),element('td',row.sn),element('td',row.stamp),status,action);
  return tr;
}
function display(data) {
  const switched=state?.current.id!==data.current.id;
  state=data;busy=false;
  drawBatches();
  const top=data.current.total-(data.page-1)*data.pageSize;
  $('items').replaceChildren(...data.rows.map((r,i)=>makeRow(r,top-i)));
  $('items').closest('.scroll').scrollTop=0;
  if(switched||!data.current.total) standby();
  else if(data.rows.length && data.page===1) feedback('','最近录入 · '+data.rows[0].sn,data.rows[0].stamp);
  summary();focusCode();
}
function saved({row,current}) {
  pending--;
  state.current=current;
  Object.assign(state.batches.find(b=>b.id===current.id),current);
  state.pages=Math.ceil(current.total/state.pageSize);
  if(state.page!==1) {
    if(!pending) change('page',{page:1});
  } else {
    const body=$('items');
    body.prepend(makeRow(row,current.total));
    if(body.children.length>state.pageSize) body.lastChild.remove();
    body.closest('.scroll').scrollTop=0;
  }
  summary();
  feedback(row.repeat?'repeat':'saved',row.sn,row.repeat?'重复码，已保留本次录入 · '+row.stamp:'已录入 · '+row.stamp);
}
function submit() {
  if(input.disabled||dialog.open) return;
  const code=input.value.trim();
  if(!code) {reset();focusCode();return;}
  if(code.length>512 || /[^\x20-\x7e]/.test(code)) {
    feedback('error','未录入，请检查 SN','仅支持最多 512 位半角英文、数字和符号。按 Esc 清空。');return;
  }
  pending++;controls();
  send('scan',{code,at:Date.now()});
  reset();focusCode();
}
$('save').onclick=submit;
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
  if (dialog.open || input.disabled || e.altKey || e.metaKey) return;
  if (e.ctrlKey) {
    if (e.code === 'KeyV') { e.preventDefault(); $('paste').click(); }
    return;
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Tab') {
    if (input.value || e.target===input) { e.preventDefault(); submit(); }
    return;
  }
  if (e.code === 'Escape') { standby(); reset(); focusCode(); return; }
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
  if ($('auto').checked && burst >= 6 && burst === input.value.length) timer = setTimeout(submit,350);
},true);

bridge.addEventListener('message',({data})=>{
  switch(data.type){
    case 'directories': directories=data;break;
    case 'folder':
      if(dialog.open&&!$('locations').hidden){
        if(data.folder) setFolder(data.folder);
        if(data.message) notice(data.message,true);
      }
      break;
    case 'state': display(data);break;
    case 'saved': saved(data);break;
    case 'paste': {
      const text=data.code.trim();
      if(!text||text.length>512||/[^\x20-\x7e]/.test(text)){
        feedback('error','无法粘贴','请复制一条 SN，仅限半角英文、数字和符号，最多 512 位。');
        focusCode();break;
      }
      stopBurst();update(text,text.length);break;
    }
    case 'exported':
      savingFile(false);
      if(data.count) {
        if(!data.copy) lastFolder=data.destination.slice(0,data.destination.lastIndexOf('\\')+1);
        dialog.close();
        const title=data.copied?'已复制 Excel 文件，到目标文件夹按 Ctrl+V':data.copy?'文件已生成，剪贴板忙，请手动复制':'已导出 '+data.count+' 条记录';
        feedback('exported',title,data.destination);
      } else notice(data.message||'保存失败，请重新选择文件夹。',true);
      break;
    case 'error':
      busy=false;
      if(data.action==='scan'){
        pending--;
        if(!input.value) update(data.code,data.code.length);
        if(!dialog.open) ask('录入未保存',data.code+'\n'+data.message+'\n请检查记录并重新扫码。','知道了');
      }
      feedback('error','操作未完成',data.message);controls();focusCode();break;
    case 'fatal':
      fatal=true;exporting=false;controls();
      if(dialog.open) dialog.close();
      feedback('error','本地服务已停止',data.message||'请重新打开工作台，核对最后一条记录。');break;
  }
});
window.addEventListener('focus',focusCode);
send('ready');
