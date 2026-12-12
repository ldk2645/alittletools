import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { InputError, maxUpload, readReport } from './src/report.js';

import {applyDailyNotes} from './src/daily-notes.js';
import {preferences} from './src/preferences.js';
const token = randomBytes(24).toString('hex');
const files = {
  '/journal.css': ['journal.css','text/css; charset=utf-8'],
  '/journal.js': ['journal.js','text/javascript; charset=utf-8'],
  '/analysis-ui.js':['analysis-ui.js','text/javascript; charset=utf-8'],
  '/grid.js': ['grid.js','text/javascript; charset=utf-8'],
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
let importing = false;

function json(response, code, payload) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function importFile(request, response) {
  if (request.headers['x-workbench-token'] !== token) return json(response, 403, { error: '请在工作台页面重新导入。' });
  const size = Number(request.headers['content-length']);
  if (!Number.isSafeInteger(size) || size < 1 || size > maxUpload) {
    return json(response, 413, { error: '请选择不超过 40 MB 的 .xlsx 工作簿。' });
  }
  if (importing) return json(response, 409, { error: '正在读取另一份工作簿，请稍后重试。' });
  importing = true;
  try {
    const password = decodeURIComponent(request.headers['x-workbook-password'] || '');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes=Buffer.concat(chunks),report=await readReport(bytes,password);
    report.workbookId=createHash('sha256').update(bytes).digest('hex');
    await applyDailyNotes(report, process.env.TAOBAO_NOTES_DIR || process.cwd());
    json(response,200,report);
  } catch (error) {
    if (error instanceof InputError) return json(response, 400, { error: error.message });
    json(response, 500, { error: '读取工作簿失败，请重新打开工作台后重试。' });
  } finally {
    importing = false;
  }
}

const server = createServer(async (request, response) => {
  const host = `127.0.0.1:${server.address().port}`;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if (request.headers.host !== host) return json(response, 403, { error: '请通过本机工作台地址打开。' });
  const route = request.url;
  if(route==='/api/appearance' && ['GET','PUT'].includes(request.method)){
    if(request.headers['x-workbench-token']!==token)return json(response,403,{error:'需要工作台会话'});
    try{return json(response,200,await preferences(request))}catch{return json(response,400,{error:'显示设置未保存'})}
  }
  if(request.method==='GET'&&route==='/api/health')return json(response,200,{app:'taobao-performance',pid:process.pid});
  if (request.method === 'POST' && route === '/api/import') return importFile(request, response);
  if (request.method === 'GET' && Object.hasOwn(files, route)) {
    try {
      const [file, type] = files[route];
      const data = await readFile(new URL(`./public/${file}`, import.meta.url), 'utf8');
      response.writeHead(200, { 'Content-Type': type });
      return response.end(route === '/' ? data.replace('__WORKBENCH_TOKEN__', token) : data);
    } catch {
      return json(response, 500, { error: '工作台文件缺失。' });
    }
  }
  return json(response, 404, { error: '找不到此页面。' });
});

server.listen(0, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
