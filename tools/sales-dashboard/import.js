'use strict';
const text = v => String(v ?? '').trim();
function label(v) {
  const name = text(v);
  if (!name || /[<>"|]/.test(name)) throw Error('平台或品类为空，或包含不支持的符号 < > " |');
  return name.replaceAll('&','&amp;');
}
function dateKey(value, year, epoch1904) {
  if (value instanceof Date) return value.toISOString().slice(0,10);
  if (typeof value === 'number' && value > 20000 && value < 100000)
    return new Date((Math.floor(value)-(epoch1904?24107:25569))*86400000).toISOString().slice(0,10);
  if (/^\d+$/.test(text(value)) && text(value).length!==8)throw Error('请填写完整日期');
  const match = text(value).match(/^(?:(\d{4})[-年/.]?)?(\d{1,2})[-月/.]?(\d{1,2})日?(?:[T ]\d{1,2}:\d{2}.*)?$/);
  if (!match) throw Error('日期无法识别，请使用 YYYY-MM-DD');
  const [,y=year,m,d] = match;
  const key = [y,m.padStart(2,'0'),d.padStart(2,'0')].join('-');
  if (new Date(Date.UTC(+y,+m-1,+d)).toISOString().slice(0,10)!==key) throw Error('无效日期 '+key);
  return key;
}
function parseCSV(source) {
  const data = [], delim = source.split(/\r?\n/)[0].includes('\t') ? '\t' : ',';
  let row=[], cell='', quoted=false;
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(c==='"'){
      if(quoted && source[i+1]==='"'){cell+='"'; i++;}
      else quoted=!quoted;
    } else if(!quoted && c===delim){row.push(cell);cell='';}
    else if(!quoted && /[\r\n]/.test(c)){
      data.push([...row,cell]); row=[];cell='';
      if(c==='\r' && source[i+1]==='\n') i++;
    } else cell+=c;
  }
  if(quoted) throw Error('CSV 引号不完整');
  if(cell || row.length)data.push([...row,cell]);
  return data;
}
function collector(year,unit){
  const dates=new Set(), platforms=new Set(), groups=new Map(), skipped=[];
  let count=0;
  function add(date,platform,category,sub,amount,scale){
    const p=label(platform), cat=label(category), name=label(sub);
    const value=text(amount).replace(/[¥￥,，\s]/g,'');
    const n=/^(-|—|未上架|暂无)?$/.test(value)?0:Number(value)/scale;
    if(!Number.isFinite(n)||n<0) throw Error('销售额必须是非负数字，请核对金额列');
    dates.add(date);platforms.add(p);
    const key=cat+'|'+name;
    if(!groups.has(key)) groups.set(key,{cat,sub:name,values:new Map()});
    const values=groups.get(key).values, index=date+'|'+p;
    values.set(index,(values.get(index)||0)+n);
    if(++count>500000)throw Error('明细超过 50 万条，请分批导入');
  }
  function sheet(data,title,epoch=false){
    const pos=data.slice(0,25).findIndex(row=>row?.some(v=>/^(大类|一级类目|一级分类|商品大类|品类大类|分类)$/.test(text(v))));
    if(pos<0){skipped.push(title);return;}
    const headers=data[pos].map(v=>text(v).replace(/\s/g,''));
    const col=pattern=>headers.findIndex(h=>pattern.test(h));
    const c=col(/^(大类|一级类目|一级分类|商品大类|品类大类|分类)$/);
    const s=col(/^(细分品类|细分类目|子品类|二级类目|二级分类|品类|小类|商品名称|产品名称|型号)$/);
    const d=col(/^(日期|时间|销售日期|下单日期|下单时间|付款日期|交易日期|统计日期)$/);
    const p=col(/^(平台|销售平台|平台名称|渠道|店铺|店铺名称)$/);
    const a=col(/^(销售额|销售金额|成交金额|金额|GMV|实付金额)([（(]?(万?元|万)[）)]?)?$/i);
    const scale=a<0?unit:headers[a].includes('万')?1:headers[a].includes('元')?10000:unit;
    const long=d>=0&&p>=0&&a>=0;
    const wide=[];
    if(!long && s>=0){
      let day;
      for(let i=Math.max(s,c)+1;i<Math.max(headers.length,data[pos+1]?.length||0);i++){
        const raw=data[pos][i];
        if(text(raw)){
          try{day=dateKey(raw,year,epoch);}catch{day=null;}
        }
        const platform=text(data[pos+1]?.[i]);
        if(day && platform && !/合计|小计|总计|汇总|目标|达成率/.test(platform))wide.push([i,day,platform]);
      }
    }
    if(s<0||(!long&&!wide.length)){skipped.push(title);return;}
    let cat='';
    for(let i=pos+(long?1:2);i<data.length;i++){
      const r=data[i];
      if(!r || !r.some(v=>text(v))) continue;
      if(!text(r[s]) && !text(r[a]) && !wide.some(([j])=>text(r[j]))) {cat=text(r[c])||cat;continue;}
      if(/^(合计|小计|总计|汇总)$/.test(text(r[c])) || /^(合计|小计|总计|汇总)$/.test(text(r[s])))continue;
      cat=text(r[c])||cat;
      try{
        if(long) add(dateKey(r[d],year,epoch),r[p],cat,r[s],r[a],scale);
        else for(const [j,day,platform] of wide)add(day,platform,cat,r[s],r[j],scale);
      }catch(e){throw Error(title+' 第 '+(i+1)+' 行：'+e.message);}
    }
  }
  function legacy(source){
    const match=source.match(/const\s+RAW\s*=\s*(\{[\s\S]*?\})\s*;\s*const\s+dates/);
    if(!match)throw Error('未找到旧版看板的 RAW 数据');
    const raw=JSON.parse(match[1]);
    for(const row of raw.rows) raw.dates.forEach((d,i)=>raw.plats.forEach((p,j)=>
      add(dateKey(d,year),p,row.cat,row.sub,row.vals[i][j],1)));
  }
  function finish(){
    if(!count)throw Error('没有识别到销售明细，请参照模板检查表头与日期。');
    const days=[...dates].sort(), plats=[...platforms];
    if(days.length>366||plats.length>80||groups.size*days.length*plats.length>3000000)throw Error('数据范围过大，请按月份或平台拆分');
    const rows=[...groups.values()].map(({cat,sub,values})=>({cat,sub,vals:days.map(d=>plats.map(p=>values.get(d+'|'+p)||0))}));
    return {dates:days,plats,rows,skipped};
  }
  return {sheet,legacy,finish};
}

if(typeof window==='undefined') module.exports={collector,parseCSV,dateKey};
else window.addEventListener('DOMContentLoaded',()=>{
  const get=id=>document.getElementById(id), board=get('board'), template=board.innerHTML;
  const samples=[['日期','平台','大类','细分品类','销售额（元）']];
  for(let day=1;day<=14;day++) ['线上商城','品牌店','直营渠道'].forEach((platform,i)=>
    ['杯具','餐具','台灯','落地灯','靠垫','收纳盒'].forEach((sub,j)=>
      samples.push(['2026-01-'+String(day).padStart(2,'0'),platform,['餐厨','照明','家居'][j>>1],sub,Math.round((12+7*Math.sin(day/2+i+j)+day*.6)*(5-i)*(j+2)*90)])));
  get('year').value=new Date().getFullYear();
  const message=(msg,error=false)=>{get('message').textContent=msg;get('message').style.color=error?'#af3125':'#475875';};
  let busy=false;
  async function load(files){
    if(busy)return;
    busy=true;
    get('choose').disabled=true;
    try{
      const year=get('year').value;
      if(!/^\d{4}$/.test(year)||+year<1900)throw Error('请输入有效年份');
      const store=collector(year,+get('unit').value);
      message('正在本机读取数据…');
      if(!files)store.sheet(samples,'示例');
      else {
        if(files.reduce((s,f)=>s+f.size,0)>30000000)throw Error('本次文件合计超过 30 MB，请分批导入。');
        for(const file of files){
          if(/\.xlsx$/i.test(file.name)){
            const wb=new ExcelJS.Workbook();
            try{await wb.xlsx.load(await file.arrayBuffer());}catch{throw Error(file.name+' 无法读取，请另存为未加密的 .xlsx');}
            for(const ws of wb.worksheets){
              const title=file.name+' / '+ws.name;
              if(ws.state!=='visible')continue;
              const rows=[];
              ws.eachRow((row,i)=>{
                const values=[];
                row.eachCell((cell,j)=>{
                  const v=cell.value;
                  values[j-1]=v instanceof Date?v:typeof v==='object'?v?.result??cell.text:v;
                });
                rows[i-1]=values;
              });
              store.sheet(rows,title,wb.properties.date1904);
            }
          }else if(/\.csv$/i.test(file.name))store.sheet(parseCSV(await file.text()),file.name);
          else if(/\.html?$/i.test(file.name))store.legacy(await file.text());
          else throw Error('请选择 .xlsx、.csv 或旧版 .html');
        }
      }
      const raw=store.finish();
      board.innerHTML=template;
      board.hidden=false;
      dashboard(raw);
      get('source').textContent=(files?files.map(f=>f.name).join('、'):'演示数据')+' · '+new Set(raw.rows.map(r=>r.cat)).size+' 大类 / '+raw.rows.length+' 个细分品类 × '+raw.plats.length+' 个平台 · 金额单位为万元';
      message('已载入 '+raw.dates.length+' 个有数据的日期，按日期顺序计算日均和区间。'+(raw.skipped.length?' 未识别并跳过：'+raw.skipped.join('、'):' 再次选择文件将替换当前结果。'),!!raw.skipped.length);
    }catch(e){message('导入失败，未切换数据。'+e.message,true);}
    finally{busy=false;get('choose').disabled=false;}
  }
  get('choose').onclick=get('drop').onclick=()=>get('files').click();
  get('files').onchange=e=>{if(e.target.files.length)load([...e.target.files]);e.target.value='';};
  get('demo').onclick=()=>load(null);
  const box=document.querySelector('.loader');
  document.ondragover=e=>{e.preventDefault();box.classList.add('over');};
  document.ondragleave=()=>box.classList.remove('over');
  document.ondrop=e=>{e.preventDefault();box.classList.remove('over');if(e.dataTransfer.files.length)load([...e.dataTransfer.files]);};
  get('template').onclick=async()=>{
    const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('销售明细');
    sheet.addRows(samples.slice(0,7));sheet.columns.forEach(c=>c.width=20);
    sheet.getRow(1).font={bold:true,color:{argb:'FF2559BF'}};
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]));
    link.download='销售明细模板.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  load(null);
});
