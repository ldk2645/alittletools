import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { parseFiles, selectRows, catalog, schema, fail, LIMITS } from './src/workbooks.js';
import { buildPivot, validateConfig, applyFilters, groupKey } from './src/pivot.js';
import { exportWorkbook, exportFilesWorkbook } from './src/export.js';
import { buildFilePivots } from './src/file-pivots.js';
import { createPreferenceStore, productFilter } from './src/filter-memory.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const preferences = createPreferenceStore(path.join(process.env.JOURNAL_DATA_DIR || path.join(root, '.runtime'), 'filter-preferences.json'));
const datasets = new Map(); let parsing = false;
export const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  const origin = req.headers.origin;
  if (origin && origin !== `http://${req.headers.host}`) return res.status(403).json({ error: '请从本机工作台页面操作。' });
  next();
});
app.use('/api/preferences/update', express.json({ limit: '60mb' }));
app.use(express.json({ limit: '2mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.fileBytes, files: 8, fields: 0, parts: 8 } });
function getDataset(id) {
  const d = datasets.get(id);
  if (!d || Date.now() - d.lastUsed > 4 * 3600000) { datasets.delete(id); throw fail('数据已过期或服务已重启，请重新上传文件。', 410); }
  d.lastUsed = Date.now(); return d;
}
async function createDataset(inputs) {
  if (parsing) throw fail('正在解析另一批文件，请稍后重试。', 409);
  parsing = true;
  try {
    if (new Set(inputs.map(f => f.name)).size !== inputs.length) throw fail('存在同名文件，请分别重命名后上传。');
    const dataset = await parseFiles(inputs); dataset.id = randomUUID(); dataset.lastUsed = Date.now();
    for (const [id, d] of datasets) if (Date.now() - d.lastUsed > 4 * 3600000) datasets.delete(id);
    if (datasets.size >= 3) datasets.delete([...datasets.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0][0]);
    datasets.set(dataset.id, dataset); return catalog(dataset);
  } finally { parsing = false; }
}
function selected(body) { return selectRows(getDataset(body.datasetId), body.selections); }

app.get('/api/health', (req, res) => res.json({ app: 'journal-pivot-workbench', version: '1.5.0', pid: process.pid, instanceId: process.env.JOURNAL_INSTANCE_ID || '' }));
app.post('/api/upload', upload.array('files', 8), async (req, res) => {
  const inputs = (req.files || []).map(f => {
    const decoded = Buffer.from(f.originalname, 'latin1').toString('utf8');
    return { name: path.basename(decoded.includes('\uFFFD') ? f.originalname : decoded), buffer: f.buffer };
  });
  res.json(await createDataset(inputs));
});
app.post('/api/samples', async (req, res) => {
  const folder = process.env.JOURNAL_SAMPLE_DIR ? path.resolve(process.env.JOURNAL_SAMPLE_DIR) : path.resolve(root, '..');
  const names = (await readdir(folder)).filter(n => /\.xlsx$/i.test(n) && !n.startsWith('~$')).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (!names.length) throw fail('示例文件不存在，请使用上传按钮。');
  if (names.length > 8) throw fail('示例文件超过 8 个，请使用上传按钮选择需要的文件。');
  const inputs = [];
  for (const name of names) inputs.push({ name, buffer: await readFile(path.join(folder, name)) });
  res.json(await createDataset(inputs));
});
app.post('/api/schema', (req, res) => res.json(schema(selected(req.body))));
app.post('/api/pivot', (req, res) => res.json(buildPivot(selected(req.body), req.body.config || {})));
app.post('/api/preferences/read', async (req, res) => res.json(await preferences.read()));
app.post('/api/preferences/update', async (req, res) => res.json(await preferences.update(req.body)));
app.post('/api/file-pivots', async (req, res) => {
  const cards = buildFilePivots(getDataset(req.body.datasetId), req.body.selections, req.body.configs || {}, await preferences.read());
  res.json({ cards: cards.map(({ data, ...card }) => card) });
});
app.post('/api/details', async (req, res) => {
  const data = selected(req.body), config = validateConfig(data, req.body.config || {});
  if (req.body.fileId) {
    const file = getDataset(req.body.datasetId).files.find(f => f.id === req.body.fileId);
    if (!file || req.body.selections.some(s => s.fileId !== file.id)) throw fail('请选择当前文件。');
    data.records = productFilter(data, await preferences.read(), file.name).records;
  }
  const rows = applyFilters(data.records, config.filters, config.dateRange).filter(r => groupKey(r, config.rows) === req.body.rowKey && (req.body.columnKey == null || String(r[config.column] ?? '') === req.body.columnKey));
  const page = Math.max(1, Math.min(Math.ceil(rows.length / 50) || 1, Number(req.body.page) || 1));
  res.json({ headers: data.headers, rows: rows.slice((page - 1) * 50, page * 50), total: rows.length, page, pageSize: 50 });
});
app.post('/api/export', async (req, res) => {
  const data = selected(req.body), pivot = buildPivot(data, req.body.config || {});
  const marks = req.body.marks && typeof req.body.marks === 'object' ? req.body.marks : {};
  const buffer = await exportWorkbook(pivot, data, marks);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('数据透视结果.xlsx')}`);
  res.send(buffer);
});
app.post('/api/export-files', async (req, res) => {
  const cards = buildFilePivots(getDataset(req.body.datasetId), req.body.selections, req.body.configs || {}, await preferences.read());
  const invalid = cards.find(c => c.error);
  if (invalid) throw fail(`「${invalid.fileName}」的设置需要修正：${invalid.error}`);
  const buffer = await exportFilesWorkbook(cards, req.body.marksByFile || {});
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('各文件透视结果.xlsx')}`);
  res.send(buffer);
});
app.use(express.static(path.join(root, 'public')));
app.use((err, req, res, next) => {
  let message = err.message, status = err.status || 500;
  if (err instanceof multer.MulterError) { status = 400; message = err.code === 'LIMIT_FILE_SIZE' ? '单个文件不能超过 20 MB。' : '最多同时上传 8 个 .xlsx 文件。'; }
  if (err.type === 'entity.parse.failed') { status = 400; message = '请求内容无效，请刷新后重试。'; }
  if (status >= 500) { console.error(err); message = '处理失败，请确认表格格式后重试，或查看 .runtime/server-error.log。'; }
  res.status(status).json({ error: message });
});

export async function startServer(startPort = Number(process.env.PORT) || 4177, saveRuntime = true) {
  for (let port = startPort; port < startPort + 20; port++) {
    try {
      const server = await new Promise((resolve, reject) => { const s = app.listen(port, '127.0.0.1', err => err ? reject(err) : resolve(s)); s.once('error', reject); });
      const actualPort = server.address().port;
      const runtime = { pid: process.pid, port: actualPort, url: `http://127.0.0.1:${actualPort}`, root };
      if (saveRuntime) { await mkdir(path.join(root, '.runtime'), { recursive: true }); await writeFile(path.join(root, '.runtime/server.json'), JSON.stringify(runtime)); }
      console.log(`Excel 透视工作台已启动：${runtime.url}`);
      return server;
    } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
  }
  throw new Error('4177 起的连续 20 个端口均被占用，请通过 PORT 指定端口。');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await startServer();
