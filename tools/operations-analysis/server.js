import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {readWorkbook,InputError} from './src/workbook.js';

const token=randomBytes(24).toString('hex');
const assets=new Map(['index.html','style.css','app.js','model.js','charts.js'].map(file=>[file==='index.html'?'/':'/'+file,'public/'+file]));
assets.set('/echarts.js','node_modules/echarts/dist/echarts.min.js');
const types={css:'text/css',js:'text/javascript',html:'text/html'};
let busy=false;
function json(res,status,body){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
}
async function ingest(req,res){
  if(req.headers['x-workbench-token']!==token)return json(res,403,{error:'请从本机工作台重新打开。'});
  const length=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(length)||length<1||length>40*1024*1024)return json(res,413,{error:'请上传非空且不超过 40 MB 的 .xlsx 文件。'});
  if(busy)return json(res,409,{error:'正在读取另一份文件，请稍后再试。'});
  busy=true;
  try{
    const data=[];
    for await(const chunk of req)data.push(chunk);
    const pwd=decodeURIComponent(req.headers['x-password']||'');
    const result=await readWorkbook(Buffer.concat(data),pwd);
    json(res,200,result);
  }catch(e){
    if(e instanceof InputError)return json(res,400,{error:e.message,password:e.password});
    json(res,500,{error:'本次读取失败，请重试。'});
  }finally{busy=false}
}
const server=createServer(async (req,res)=>{
  const host='127.0.0.1:'+server.address().port;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
  if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))return json(res,403,{error:'仅支持本机访问。'});
  if(req.url==='/api/health')return json(res,200,{app:'operations-analysis',pid:process.pid});
  if(req.method==='POST'&&req.url==='/api/import')return ingest(req,res);
  if(req.method==='GET'&&assets.has(req.url)){
    const file=assets.get(req.url);
    try{
      const data=await readFile(new URL(file,import.meta.url),'utf8');
      res.writeHead(200,{'Content-Type':types[file.split('.').pop()]+'; charset=utf-8'});
      res.end(req.url==='/'?data.replace('__TOKEN__',token):data);
    }catch{json(res,500,{error:'工作台文件缺失。'})}
    return;
  }
  json(res,404,{error:'找不到此页面。'});
});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
