(() => {
  const root=document.documentElement, app=root.dataset.journal, key='journal.ui.v1.'+app;
  const trigger=document.createElement('button'), dialog=document.createElement('dialog');
  trigger.className='jw-settings'; trigger.textContent='显示设置';dialog.className='jw-dialog';
  const bar=document.querySelector('.top-actions,header nav,.topbar');bar.append(trigger); document.body.append(dialog);
  const themeOptions={light:'浅色',dark:'深色',system:'跟随系统'}, densities={compact:'紧凑',standard:'标准',comfortable:'宽松'};
  const zooms={auto:'自适应',100:'100%',125:'125%',150:'150%',175:'175%'};
  const config={theme:'light',density:'standard',zoom:'auto'};
  try{const saved=JSON.parse(localStorage.getItem(key)||'{}');for(const [k,opts] of Object.entries({theme:themeOptions,density:densities,zoom:zooms}))if(Object.hasOwn(opts,saved[k]))config[k]=saved[k];}catch{}
  const system=matchMedia('(prefers-color-scheme:dark)');
  function apply(){root.dataset.jwDark=String(config.theme==='dark'||(config.theme==='system'&&system.matches));root.dataset.jwDensity=config.density;if(app!=='review')root.style.zoom=config.zoom==='auto'?'1':String(Number(config.zoom)/100);}
  let changed=false,writes=Promise.resolve();
  const headers={'x-workbench-token':document.querySelector('meta[name=workbench-token]')?.content||'','content-type':'application/json'};
  if(app==='taobao')fetch('/api/appearance',{headers}).then(r=>r.json()).then(saved=>{if(!changed&&saved?.version===1){for(const k of Object.keys(config)){if(saved[k])config[k]=saved[k]}apply();dialog.querySelectorAll('[data-pref]').forEach(s=>s.value=config[s.dataset.pref])}}).catch(()=>{});
  apply();system.addEventListener('change',()=>{if(config.theme==='system')apply()});
  dialog.innerHTML='<h2>显示设置</h2><p>Ctrl+O 打开文件，Ctrl+F 查找，Esc 关闭对话框。</p><footer><button type="button">完成</button></footer>';
  const footer=dialog.querySelector('footer');footer.firstChild.onclick=()=>dialog.close();
  for(const [field,title,options] of [['theme','主题',themeOptions],['density','行密度',densities],['zoom','显示大小',zooms]]){
    if(field==='zoom'&&app==='review')continue;
    const label=document.createElement('label'),select=document.createElement('select');label.textContent=title;
    for(const [v,t] of Object.entries(options))select.add(new Option(t,v));select.dataset.pref=field;select.value=config[field];label.append(select);dialog.insertBefore(label,footer);
    select.onchange=()=>{changed=true;config[field]=select.value;apply();if(app==='taobao'){const body=JSON.stringify({version:1,...config});writes=writes.then(async()=>{const r=await fetch('/api/appearance',{method:'PUT',headers,body});if(!r.ok)throw Error()}).catch(()=>label.title='当前显示设置仅本次有效')}try{localStorage.setItem(key,JSON.stringify(config))}catch{label.title='仅本次有效'}};
  }
  trigger.onclick=()=>dialog.showModal();dialog.addEventListener('close',()=>trigger.focus());
  document.addEventListener('keydown',e=>{
    if(!e.ctrlKey||e.shiftKey||e.altKey||document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,[contenteditable=true]'))return;
    const find=e.key.toLowerCase()==='f',open=e.key.toLowerCase()==='o';if(!find&&!open)return;
    const target=document.querySelector(find?'#searchInput,#model-search,#review-search':'#fileInput,#file,input[type=file]');
    if(target&&(open||target.getClientRects().length)){e.preventDefault();if(open)target.click();else target.focus()}
  });
})();
