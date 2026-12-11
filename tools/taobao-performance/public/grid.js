/* Only tbody cells participate. Merged headers and footer totals are outside the selection. */
function attachGrid(table, toolbar, labels) {
  let anchor=null,end=null,drag=false;
  const rows=()=>Array.from(table.tBodies[0].rows).filter(r=>!r.hidden);
  const cellAt=(p)=>rows()[p.r]?.cells[p.c];
  const pos=cell=>({r:rows().indexOf(cell.parentElement),c:cell.cellIndex});
  table.tabIndex=0;
  toolbar.innerHTML='<label>复制范围 <select><option>选区</option><option>整行</option><option>整列</option></select></label><label><input type="checkbox">显示值</label><label><input type="checkbox">附列名</label><button type="button">复制</button><small role="status"></small>';
  const scope=toolbar.querySelector('select'),[display,headers]=toolbar.querySelectorAll('input'),status=toolbar.querySelector('small');
  const clear=()=>{anchor=end=null;table.querySelectorAll('.grid-selected,.grid-active').forEach(c=>c.classList.remove('grid-selected','grid-active'));};
  function bounds(){return [Math.min(anchor.r,end.r),Math.max(anchor.r,end.r),Math.min(anchor.c,end.c),Math.max(anchor.c,end.c)]}
  function paint(){table.querySelectorAll('.grid-selected,.grid-active').forEach(c=>c.classList.remove('grid-selected','grid-active'));const [a,b,c,d]=bounds();const visible=rows();for(let i=a;i<=b;i++)for(let j=c;j<=d;j++)visible[i]?.cells[j]?.classList.add('grid-selected');cellAt(end)?.classList.add('grid-active')}
  function choose(e){const cell=e.target.closest('td,th');if(!cell||cell.closest('tbody')!==table.tBodies[0]||e.target.closest('input,button,select,textarea,a'))return;
    const p=pos(cell);if(e.type==='pointerdown'){if(e.button!==0)return;table.focus({preventScroll:true});if(!e.shiftKey||!anchor)anchor=p;drag=true;e.preventDefault()}else if(!drag||!anchor)return;
    end=p;paint();}
  table.addEventListener('pointerdown',choose);table.addEventListener('pointerover',choose);
  window.addEventListener('pointerup',()=>drag=false);
  async function copy(){
    if(!anchor){status.textContent='请先选择数据单元格';return}
    let [a,b,c,d]=bounds();const visible=rows();if(scope.value==='整行'){c=0;d=labels.length-1}if(scope.value==='整列'){a=0;b=visible.length-1}
    const quote=v=>/[\t\r\n"]/.test(v)?'"'+v.replaceAll('"','""')+'"':v;
    const lines=headers.checked?[labels.slice(c,d+1).map(quote).join('\t')]:[];
    for(let i=a;i<=b;i++){const fields=[];for(let j=c;j<=d;j++){const cell=visible[i].cells[j],input=cell.querySelector('input:not([type=checkbox])');
      let v=input?input.value:display.checked?(cell.querySelector(".model-link")?cell.dataset.raw:cell.innerText):cell.dataset.raw??cell.innerText;
      if(!cell.hasAttribute('data-number')&&/^\s*[=+@-]|^[\r\n\t]/.test(v))v="'"+v;fields.push(quote(v));}lines.push(fields.join('\t'));}
    try{await navigator.clipboard.writeText(lines.join('\r\n'));status.textContent='已复制 '+(b-a+1)+' 行'}catch{status.textContent='剪贴板写入失败，请检查浏览器权限'}
  }
  toolbar.querySelector('button').onclick=copy;
  const menu=document.createElement('dialog');menu.className='copy-menu';document.body.append(menu);
  for(const mode of ['选区','整行','整列']){
    const button=document.createElement('button');button.textContent='复制'+mode;
    button.onclick=()=>{scope.value=mode;menu.close();copy();table.focus({preventScroll:true})};menu.append(button);
  }
  menu.addEventListener('click',e=>{if(e.target===menu)menu.close()});
  table.addEventListener('contextmenu',e=>{
    const cell=e.target.closest('td,th');if(!cell||!table.tBodies[0].contains(cell)||e.target.closest('input,textarea,button'))return;
    e.preventDefault();const p=pos(cell);const inside=anchor&&bounds().every((v,i)=>[p.r>=v,p.r<=v,p.c>=v,p.c<=v][i]);
    if(!inside){anchor=end=p;paint()}menu.style.left=Math.max(0,Math.min(e.clientX,innerWidth-180))+'px';menu.style.top=Math.max(0,Math.min(e.clientY,innerHeight-180))+'px';menu.showModal();
  });
  table.addEventListener('keydown',e=>{
    if(e.target!==table||!rows().length)return;
    if(e.key==='Escape'){clear();return}
    if(e.ctrlKey&&e.key.toLowerCase()==='c'&&anchor){e.preventDefault();copy();return}
    if(e.ctrlKey&&e.key.toLowerCase()==='a'){e.preventDefault();anchor={r:0,c:0};end={r:rows().length-1,c:labels.length-1};paint();return}
    const delta={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}[e.key];if(!delta)return;
    e.preventDefault();const previous=end||{r:0,c:0};end={r:Math.max(0,Math.min(rows().length-1,previous.r+(anchor?delta[0]:0))),c:Math.max(0,Math.min(labels.length-1,previous.c+(anchor?delta[1]:0)))};
    if(!e.shiftKey||!anchor)anchor=end;paint();cellAt(end).scrollIntoView({block:'nearest',inline:'nearest'});
  });
  return clear;
}
