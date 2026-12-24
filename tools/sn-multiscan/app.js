'use strict';
const $=id=>document.getElementById(id), bridge=window.chrome.webview;
const send=(action,fields={})=>bridge.postMessage({action,...fields});
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
let busy=true,live=true,registered=false,unique=0,stats={total:0},last=null,filter='all',page=1,blocked=false,confirmAction,dirty=false;
function tip(message=''){
 $('tip').hidden=!message;$('tip').firstElementChild.textContent=message;
}
$('tip').lastElementChild.onclick=()=>tip();
function controls(){
 const lock=busy||blocked,off=lock||!unique;
 $('pick').disabled=lock;$('clear').disabled=off;
 for(const id of ['submit','code','paste'])$(id).disabled=off;
 for(const id of ['export','reset'])$(id).disabled=lock||!stats.total;
 $('code').placeholder=busy?'请等待处理完成':!unique?'请先导入 Excel 表格':'扫描 SN 码，回车或 Tab 提交';
 $('status').textContent=blocked?'已停止':busy?'处理中':!live?'窗口失焦，已暂停':!unique?'未导入':!registered?'设备不可用':'多枪接收中';
 $('status').className=!off&&live&&registered?'on':'';
 for(const b of $('files').querySelectorAll('button'))b.disabled=lock;
}
function showResult(){
 const row=last;
 $('result').className=row?.kind||'';
 $('result').querySelector('use').setAttribute('href','#'+({hit:'check',missing:'no',repeat:'history'}[row?.kind]||'scan'));
 $('last').textContent=row?row.label+'　'+row.code:unique?'等待扫码':'等待导入表格';
 $('last').title=row?.code||'';
 $('detail').textContent=row?[row.device,row.time.slice(11),row.kind==='repeat'?'首次录入 #'+row.first:'',row.source||(row.kind==='missing'?'请核对实物和比对表格':'')].filter(Boolean).join('  ·  '):
 unique?'已合并 '+unique+' 个不同 SN，可同时使用多把扫码枪':'可将一份或多份 Excel 拖入窗口，合并后统一查重';
 $('detail').title=$('detail').textContent;
}
function counts(){
 for(const id of ['total','hit','missing','repeat'])$(id).textContent=stats[id];
 $('devices').textContent='已使用 '+stats.devices+' 个输入来源';
 $('progress').max=unique||1;$('progress').value=stats.matched;
 $('done').textContent='已核对 '+stats.matched;$('remaining').textContent='待核对 '+(unique-stats.matched);
 controls();
}
function renderFiles(files){
 $('amount').textContent=files.length;$('unique').textContent=unique.toLocaleString();
 $('files').replaceChildren();
 if(!files.length)$('files').append(el('p','支持 .xlsx 和 .xlsm，自动识别「唯一码」「SN」「序列号」等列。','hint'));
 for(const file of files){
  const box=el('div','','file');
  box.innerHTML='<svg><use href="#file"/></svg>';
  const text=el('div',''),btn=el('button','×','link');
  text.title=file.name+'\n'+file.sheets.join('\n');
  text.append(el('b',file.name),el('small',file.size+' 个 SN · '+file.sheets.length+' 张工作表'+(file.rows>file.size?' · 重复 '+(file.rows-file.size):'')));
  btn.title='移除此表';btn.onclick=()=>change('remove','移除此表',file.id);
  box.append(text,btn);$('files').append(box);
 }
}
function renderRows(m){
 if(m.filter!==filter)return;
 page=m.page;
 $('rows').replaceChildren();
 for(const r of m.rows){
  const tr=el('tr',''),status=el('td','');
  status.append(el('span',r.label,'badge '+r.kind));
  tr.title=[r.time,r.source,r.kind==='repeat'?'首次扫码 #'+r.first:''].filter(Boolean).join('\n');
  for(const v of [r.id,r.code,r.device,r.time.slice(11)])tr.append(el('td',v));
  tr.append(status);$('rows').append(tr);
 }
 $('page').textContent=page+' / '+m.pages;$('prev').disabled=page<=1;$('next').disabled=page>=m.pages;
 $('empty').hidden=!!m.rows.length;$('empty').querySelector('strong').textContent=filter==='all'?'暂无扫码记录':'暂无此类记录';
 $('grid').scrollTop=0;
}
function refresh(p=1){
 page=p;
 if(dirty)return;
 dirty=true;
 requestAnimationFrame(()=>{dirty=false;send('page',{page,filter});});
}
function tab(value){
 filter=value;
 for(const b of document.querySelectorAll('[data-filter]'))b.classList.toggle('selected',b.dataset.filter===filter);
 refresh();
}
for(const b of document.querySelectorAll('[data-filter]'))b.onclick=()=>tab(b.dataset.filter);
$('prev').onclick=()=>refresh(page-1);$('next').onclick=()=>refresh(page+1);
function clearInput(){ $('code').value='';$('origin').textContent=''; }
function showLog(log){
 if(!log)return;
 $('logs').className=log.failed||log.backup?'link warn':'link';
 $('logs').title=log.dir||'未能写入日志';
 $('logs').lastElementChild.textContent=log.failed?'日志未保存':log.backup?'备用日志':'日志自动保存';
 if(log.failed){$('logAlert').hidden=false;$('logAlert').textContent='部分日志写入失败，请在关闭或换轮前导出记录。检查剩余空间和文件夹权限。';}
 else if(log.backup&&$('logAlert').hidden){$('logAlert').hidden=false;$('logAlert').textContent='日志目录不可写，已保存至同一运行目录下的 logs-backup。点击「备用日志」查看。';}
}
bridge.addEventListener('message',({data:m})=>{
 showLog(m.log);
 switch(m.type){
  case 'init':registered=m.registered;if(!registered){$('fault').hidden=false;$('fault').textContent='注册扫码设备失败，请重启工作台或使用粘贴录入。';}break;
  case 'state':
   busy=false;unique=m.unique;stats=m.stats;last=m.last;window.booted=true;
   renderFiles(m.files);counts();showResult();tip(m.warnings.join('\n'));tab('all');break;
  case 'busy':clearInput();busy=true;controls();tip();$('status').textContent=m.label;break;
  case 'progress':$('status').textContent='读取表格 '+m.done+' / '+m.total;break;
  case 'focus':live=m.active;clearInput();controls();break;
  case 'input':$('origin').textContent=m.device;$('code').value=m.code;$('code').scrollLeft=$('code').scrollWidth;break;
  case 'scan':last=m.row;stats=m.stats;counts();showResult();refresh();break;
  case 'page':renderRows(m);break;
  case 'audioError':tip('语音播放失败，请检查默认播放设备并点击试听。');break;
  case 'notice':tip(m.message);break;
  case 'exported':case 'error':busy=false;controls();tip(m.message);break;
  case 'fatal':blocked=true;controls();$('fault').hidden=false;$('fault').textContent='查重进程异常退出，请检查日志后重新启动。';break;
 }
});
const dialog=$('dialog');
function ask(title,body,cb){
 clearInput();send('pause',{value:true});confirmAction=cb;
 dialog.querySelector('h2').textContent=title;dialog.querySelector('div').textContent=body;
 $('cancel').hidden=!cb;$('ok').textContent=cb?'确定':'知道了';dialog.showModal();
}
dialog.onclose=()=>{send('pause',{value:false});if(dialog.returnValue==='ok')confirmAction?.();dialog.returnValue='';};
$('ok').onclick=()=>dialog.close('ok');$('cancel').onclick=()=>dialog.close('cancel');
function change(action,title,id){
 const go=()=>send(action,{id});
 if(stats.total||action==='clear')ask(title+'？',(action==='reset'?'保留比对表格。':'')+'本轮记录和重复标记会同时清空，已有日志保留。需要明细请先导出。',go);
 else go();
}
$('clear').onclick=()=>change('clear','清空全部比对表格');
$('reset').onclick=()=>change('reset','开始新一轮');
$('help').onclick=()=>ask('使用帮助','1. 多选或拖入 Excel。各工作表按唯一码、SN、串码或序列号列合并去重，忽略辅助唯一码。追加表格不回改历史结果。\n\n2. 扫码枪设为 USB 键盘模式、英文键位和回车或 Tab 后缀。没有后缀时可勾选自动录入，停顿 350 毫秒即提交。工作台须保持在前台。\n\n3. 每把枪应在 Windows 中显示为独立键盘。条码忽略大小写，保留前导零及符号。同一轮内跨设备重复也会播报。\n\n4. 日志按天保存在运行目录的 logs 文件夹，点击顶部日志按钮查看。退出后不接续本轮，换轮或关闭前可导出明细。');
for(const id of ['pick','submit','paste','export','logs','listen'])$(id).onclick=()=>send(id);
$('auto').onchange=()=>send('auto',{value:$('auto').checked});
$('voice').onclick=()=>{
 const value=$('voice').getAttribute('aria-checked')!=='true';
 $('voice').setAttribute('aria-checked',value);send('voice',{value});
 document.querySelectorAll('.rules span')[1].textContent=value?'播报':'已静音';
 document.querySelectorAll('.rules span')[2].textContent=value?'优先播报':'已静音';
};
document.addEventListener('keydown',e=>{
 if(dialog.open){if(e.key==='Enter'||e.key===' ')e.preventDefault();return;}
 if(e.ctrlKey&&e.key.toLowerCase()==='v'&&!$('paste').disabled){send('paste');e.preventDefault();return;}
 if(!e.ctrlKey&&!e.altKey)e.preventDefault();
},true);
for(const name of ['dragenter','dragover','dragleave','drop'])document.addEventListener(name,e=>{
 e.preventDefault();
 if(name==='dragleave'){if(!e.relatedTarget)$('drop').hidden=true;return;}
 if(name==='drop'){
  $('drop').hidden=true;
  if(dialog.open||busy||blocked){tip('请在当前操作结束后重新拖入表格');return;}
  try{bridge.postMessageWithAdditionalObjects({action:'drop'},Array.from(e.dataTransfer.files));}
  catch{tip('当前运行时不支持拖入，请点「导入 Excel」多选文件。');}
  return;
 }
 if(!dialog.open&&!busy&&!blocked){$('drop').hidden=false;e.dataTransfer.dropEffect='copy';}
});
send('ready');
