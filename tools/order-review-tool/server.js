import express from 'express';
import multer from 'multer';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {openWorkbook,describe,mappedRows,columns,mappingFor} from './src/workbooks.js';
import {classify} from './src/order-classifier.js';
import {store} from './src/json-store.js';
import {validRules} from './src/remark-store.js';
import {validPresets} from './src/preset-store.js';
import {validView} from './src/view-preferences.js';
import {defaults} from './src/group-engine.js';
import {fail} from './src/workbook-zip.js';
const root=path.dirname(fileURLToPath(import.meta.url)),dataDir=process.env.ORDER_REVIEW_DATA_DIR||path.join(root,'.runtime');
const stores=new Map([['view',store(path.join(dataDir,'view.json'),defaults,validView)],['presets',store(path.join(dataDir,'presets.json'),()=>[],validPresets)],['rules',store(path.join(dataDir,'remarks.json'),()=>[],validRules)]]);
const platforms=JSON.parse(await readFile(path.join(root,'config/platform-aliases.json'),'utf8'));
export const app=express();
app.disable('x-powered-by');
app.use((req,res,next)=>{
  if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||'')||req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)return res.sendStatus(403);
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"});next();
});
app.use(express.json({limit:'4mb'}));
app.get('/api/health',(_,res)=>res.json({app:'order-review-tool',pid:process.pid,instanceId:process.env.ORDER_REVIEW_INSTANCE_ID||'',version:'0.3.0'}));
for(const [key,s] of stores){
  app.get('/api/'+key,async(_,res)=>res.json(await s.get()));
  app.put('/api/'+key,async(req,res)=>res.json(await s.put(req.body.revision,req.body.value)));
}
const books=new Map();
async function open(bytes,name){
  const wb=await openWorkbook(bytes),token=randomUUID();
  if(books.size>=3) books.delete(books.keys().next().value);
  books.set(token,wb);return {token,name,sheets:wb.worksheets.map(describe)};
}
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:20*1024*1024,files:1,fields:0}});
app.post('/api/upload',upload.single('file'),async(req,res)=>{
  if(!req.file||!/[.]xlsx$/i.test(req.file.originalname))throw fail('请选择一个 .xlsx 文件。');
  res.json(await open(req.file.buffer,Buffer.from(req.file.originalname,'latin1').toString('utf8')));
});
app.post('/api/sample',async(_,res)=>res.json(await open(await readFile(path.join(root,'samples/synthetic-orders.xlsx')),'synthetic-orders.xlsx')));
app.post('/api/clear',(req,res)=>{books.delete(req.body.token);res.json({ok:true});});
function sheet(body){const wb=books.get(body.token);if(!wb)throw fail('导入会话已结束，请重新选择文件。',410);
 const s=wb.worksheets[body.sheet];if(!Number.isInteger(body.sheet)||!s)throw fail('工作表不存在。');return s;}
app.post('/api/columns',(req,res)=>{const names=columns(sheet(req.body),req.body.header);res.json({names,mapping:mappingFor(names)});});
app.post('/api/orders',(req,res)=>res.json(classify(mappedRows(sheet(req.body),req.body.header,req.body.mapping),platforms)));
for(const name of ['filter-engine','group-engine','remark-engine','collection']) app.get('/engine/'+name+'.js',(_,res)=>res.sendFile(name+'.js',{root:path.join(root,'src')}));
app.use(express.static(path.join(root,'public')));
app.use((err,req,res,next)=>{const status=err instanceof multer.MulterError?400:err.status||500;res.status(status).json({error:err instanceof multer.MulterError?'请选择一个 20 MB 以内的文件。':status<500?err.message:'本机处理失败，请检查文件或配置。'});});
export async function start(port=Number(process.env.PORT)||4197){
 const server=await new Promise((resolve,reject)=>{const s=app.listen(port,'127.0.0.1',err=>err?reject(err):resolve(s));s.once('error',reject);});return server;
}
if(path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT)||4197;
 for(let i=0;i<20;i++)try{
   const s=await start(port+i),url='http://127.0.0.1:'+s.address().port;
   await mkdir(path.join(root,'.runtime'),{recursive:true});await writeFile(path.join(root,'.runtime/server.json'),JSON.stringify({pid:process.pid,url}));console.log(url);break;
 }catch(e){if(e.code!=='EADDRINUSE'||i===19)throw e;}
}
