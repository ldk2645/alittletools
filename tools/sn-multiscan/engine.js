'use strict';
const {clean,key,loadFiles,run}=require('./workbook');
const {Journal,time}=require('./journal');
const path=require('node:path'),crypto=require('node:crypto');
const labels={hit:'表中已有',missing:'表中未找到',repeat:'重复扫码'};
const fileKey=f=>path.resolve(f).toLowerCase();
class Station {
 constructor(journal){
  this.log=journal;this.files=new Map();this.index=new Map();this.reset();
 }
 write(event){this.log.write({batch:this.batch,...event});}
 reset(){
  this.matched=0;this.batch=crypto.randomUUID();this.seen=new Map();this.records=[];
  this.count={hit:0,missing:0,repeat:0};this.devices=new Set();
  this.write({event:'start',files:[...this.files.values()].map(x=>x.name)});
 }
 rebuild(){
  this.index.clear();this.matched=0;
  for(const {codes,name} of this.files.values()){
   for(const [k,pos] of codes)if(!this.index.has(k)){
    this.index.set(k,name+' · '+pos);
    if(this.seen.has(k))this.matched++;
   }
  }
 }
 async add(paths,progress){
  const unique=new Map(),warnings=[];
  for(const file of paths){
   const id=fileKey(file);
   if(this.files.has(id)||unique.has(id))warnings.push(path.basename(file)+' 已导入，未重复添加');
   else unique.set(id,file);
  }
  const list=await loadFiles([...unique.values()],progress);
  for(const item of list){
   const {name,error,skipped,ignored}=item;
   if(error){warnings.push(name+' · '+error);continue;}
   if(skipped)warnings.push(name+' 有 '+skipped+' 个不可靠值已跳过，长数字请存为文本');
   if(ignored.length)warnings.push(name+' 已跳过无 SN 列工作表：'+ignored.join('、'));
   this.files.set(fileKey(item.file),item);
  }
  this.rebuild();
  this.write({event:'import',files:list.map(x=>({name:x.name,rows:x.rows,error:x.error})),unique:this.index.size,warnings});
  return warnings;
 }
 scan({code,device,voice=true,at=Date.now()},lookupResult){
  code=clean(code);
  if(!this.index.size)throw Error('请先导入含 SN 的 Excel');
  if(!code||code.length>512||/[\x00-\x1f]/.test(code))throw Error('每次请输入一个完整的 SN 码，最长 512 个字符');
  // All sources share this synchronous section. Never yield before claiming the code.
  const k=key(code),id=this.records.length+1,first=this.seen.get(k)||id;
  const source=lookupResult??this.index.get(k)??'';
  if(first===id&&source)this.matched++;
  const kind=first!==id?'repeat':source?'hit':'missing';
  const row={id,time:time(new Date(at)),device,code,kind,label:labels[kind],source,first,
   voice:voice&&kind!=='hit'?labels[kind]:''};
  this.seen.set(k,first);this.devices.add(device);this.count[kind]++;this.records.push(row);
  this.write({event:'scan',...row});
  return row;
 }
 page(page=1,filter='all'){
  const rows=Object.hasOwn(labels,filter)?this.records.filter(r=>r.kind===filter):this.records;
  const pages=Math.max(1,Math.ceil(rows.length/60));
  page=Math.min(pages,Math.max(1,Math.floor(page)||1));
  const end=rows.length-(page-1)*60;
  return {type:'page',rows:rows.slice(Math.max(0,end-60),end).reverse(),page,pages,filter};
 }
 stats(){return {...this.count,matched:this.matched,total:this.records.length,devices:this.devices.size};}
 state(warnings=[]){
  const files=[...this.files.values()].map(({name,rows,sheets,codes},i)=>({name,rows,sheets,size:codes.size,id:i}));
  return {type:'state',files,unique:this.index.size,stats:this.stats(),warnings,last:this.records.at(-1)};
 }
}
class OrderedScans {
 constructor(station,send){
  this.station=station;this.send=send;
  this.lookup=new (require('./lookup').Lookup)(station);
  this.done=Promise.resolve();
 }
 enqueue(m){
  const match=this.lookup.find(key(m.code));
  this.done=this.done.then(async()=>{
   try{
    const row=this.station.scan(m,await match);
    this.send({type:'scan',row,stats:this.station.stats()});
   }catch(e){this.send({type:'error',action:'scan',message:e.message});}
  });
 }
}
async function main(){
 const home=process.env.SN_DATA;
 const journal=new Journal([path.join(home,'logs'),path.join(home,'logs-backup')]);
 const s=new Station(journal);
 const send=m=>process.stdout.write(JSON.stringify({...m,log:journal.status()})+'\n');
 const scans=new OrderedScans(s,send);
 const rl=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const line of rl){
  let action;
  try{
   const m=JSON.parse(line);action=m.action;
   if(action==='scan'){
    scans.enqueue(m);
    continue;
   }
   await scans.done;
   switch(action){
    case 'status':send(s.state());break;
    case 'add':{
     const warnings=await s.add(m.paths,(done,total)=>send({type:'progress',done,total}));
     await scans.lookup.sync();send(s.state(warnings));break;
    }
    case 'clear':s.files.clear();s.rebuild();s.reset();scans.lookup.close();send(s.state());break;
    case 'remove':s.files.delete([...s.files.keys()][m.id]);s.rebuild();s.reset();await scans.lookup.sync();send(s.state());break;
    case 'reset':s.reset();send(s.state());break;
    case 'page':send(s.page(m.page,m.filter));break;
    case 'audioError':s.write({event:'audioError'});break;
    case 'export':
     if(!s.records.length)throw Error('本轮暂无记录');
     await run({file:m.file,records:s.records});send({type:'exported'});break;
    default:throw Error('不支持的操作');
   }
  }catch(e){send({type:'error',action,message:e.message});}
 }
 await scans.done;scans.lookup.close();
 s.write({event:'exit',...s.stats()});
}
if(require.main===module)main().catch(()=>{process.stdout.write('{"type":"fatal"}\n');process.exitCode=1;});
module.exports={Station,OrderedScans};
